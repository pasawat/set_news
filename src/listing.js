// Reads the SET news list like an ordinary visitor: open the page in a real
// browser, press the same buttons a person would, and record the news-list
// responses that the page itself loads. No direct API calls, no custom headers.
//
// Date range strategy (record which one worked after the first live run):
//   1. open the news URL with query params the page itself generates
//      (?source=company&securityType=S,L,X&fromDate=YYYY-MM-DD&toDate=YYYY-MM-DD)
//   2. fallback: press ETF / DR / a date preset / "ค้นหา" on the default page
//
// Pagination (fixed 2026-12-04): the list shows 20 rows by default and the page offers a
// rows-per-page selector and a "Go to next page" button. Three things used to end the crawl on
// page 1 and leave ~257 of 297 rows unread:
//   a) an ad lightbox (`.lightbox.show`) and the cookie banner sit on top of the pager and
//      swallow the click;
//   b) SET answers slowly (sometimes >15 s per page), so a short wait looked like "no data";
//   c) nothing recorded *why* the crawl stopped, so the run looked healthy.
// All three are handled here, and a read that still comes back incomplete is retried once with
// a fresh browser before the run gives up on it.
import { chromium } from 'playwright';
import { newsKey, parseNewsResponse, uniqueItems } from './news.js';
import { sleep } from './retry.js';

const LIST_API = '/api/cms/v1/news/set';
const DAY_MS = 24 * 3600 * 1000;
const BKK_MS = 7 * 3600 * 1000;
const NEXT_SELECTORS = [
  'ul.pagination [aria-label="Go to next page"]',
  'ul.pagination li.page-link__next button',
  '[aria-label="Go to next page"]',
];
// SET is slow: 15 s was not enough on 2026-12-04 (page 8 timed out and the crawl stopped).
const FIRST_PAGE_TIMEOUT = 25000;
const PAGE_TIMEOUT = 30000;

async function retry(fn, times, delayMs) {
  let last;
  for (let i = 0; i < times; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (i < times - 1) await sleep(delayMs * 2 ** i);
    }
  }
  throw last;
}

const bkk = (d) => new Date(d.getTime() + BKK_MS);
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${bkk(d).getUTCFullYear()}-${pad(bkk(d).getUTCMonth() + 1)}-${pad(bkk(d).getUTCDate())}`;
export const dmy = (d) => `${pad(bkk(d).getUTCDate())}/${pad(bkk(d).getUTCMonth() + 1)}/${bkk(d).getUTCFullYear()}`;

/** Biggest offered rows-per-page value that does not exceed `max` (pure, tested). */
export function pickPageSize(offered, max) {
  const values = offered.map(Number).filter((n) => Number.isFinite(n) && n > 0 && n <= max);
  return values.length ? Math.max(...values) : null;
}

function typesMatch(url, types) {
  const raw = new URL(url).searchParams.get('securityTypeIds');
  if (!raw) return false;
  const got = raw.split(',').sort().join(',');
  return got === [...types].sort().join(',');
}

function rangeMatches(url, window) {
  const p = new URL(url).searchParams;
  return p.get('fromDate') === dmy(window.from) && p.get('toDate') === dmy(window.to);
}

// Pick the smallest preset button that covers the window (fallback strategy only).
function presetFor(window) {
  const days = Math.ceil((window.to.getTime() - window.from.getTime()) / DAY_MS);
  if (ymd(window.from) === ymd(window.to)) return 'ข่าววันนี้';
  return days <= 4 ? '5D' : '1M';
}

/**
 * Close whatever covers the page: the cookie banner and the ad lightbox.
 * The lightbox reappears mid-session, so this runs before every pagination click.
 */
async function dismissOverlays(page) {
  try {
    const ok = page.getByRole('button', { name: 'ยอมรับ', exact: true });
    if ((await ok.count()) > 0 && (await ok.first().isVisible().catch(() => false))) {
      await ok.first().click({ timeout: 3000 }).catch(() => {});
    }
  } catch {
    // banner not shown
  }
  try {
    const open = page.locator('.lightbox.show').first();
    if ((await open.count()) > 0 && (await open.isVisible().catch(() => false))) {
      const close = open.locator('button').first();
      if ((await close.count()) > 0) await close.click({ timeout: 2000, force: true }).catch(() => {});
    }
  } catch {
    // no lightbox
  }
}

/**
 * Click that survives an overlay: plain click → forced click → dispatched click.
 * The lightbox and cookie bar sit on top of the pager, so the plain click is what used to fail.
 */
async function safeClick(page, locator) {
  await locator.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
  try {
    await locator.click({ timeout: 6000 });
    return 'click';
  } catch {
    await dismissOverlays(page);
    try {
      await locator.click({ timeout: 4000, force: true });
      return 'force-click';
    } catch {
      try {
        await locator.dispatchEvent('click');
        return 'dispatch-click';
      } catch {
        return null;
      }
    }
  }
}

async function acceptCookies(page) {
  await dismissOverlays(page);
}

/**
 * Switch the list to the widest rows-per-page the page offers (100 on 2026-12-04), so a
 * 297-row window is 3 pages instead of 15. Never fatal: on any problem the page keeps 20.
 */
async function selectPageSize(page, max) {
  const control = page
    .locator('div.multiselect')
    .filter({ has: page.locator('.multiselect__single', { hasText: /^\s*\d+\s*$/ }) })
    .first();
  if ((await control.count()) === 0) return { pageSize: null, method: 'no-control' };
  const current = Number((await control.locator('.multiselect__single').innerText().catch(() => '')).trim());
  if (Number.isFinite(current) && current >= max) return { pageSize: current, method: 'already-max' };

  await dismissOverlays(page);
  if (!(await safeClick(page, control))) return { pageSize: current || null, method: 'open-failed' };
  await sleep(600);

  const options = page.locator('.multiselect__option');
  const offered = [];
  const count = await options.count();
  for (let i = 0; i < count; i++) {
    const label = (await options.nth(i).innerText().catch(() => '')).trim();
    if (/^\d+$/.test(label)) offered.push({ index: i, value: Number(label) });
  }
  const wanted = pickPageSize(offered.map((o) => o.value), max);
  if (!wanted || (Number.isFinite(current) && wanted <= current)) {
    await page.keyboard.press('Escape').catch(() => {});
    return { pageSize: current || null, method: offered.length ? 'no-bigger-option' : 'no-options' };
  }
  const option = offered.find((o) => o.value === wanted);
  const click = await safeClick(page, options.nth(option.index));
  if (!click) return { pageSize: current || null, method: 'option-click-failed' };
  return { pageSize: wanted, method: `selected-${click}`, index: option.index };
}

// The rendered cards are a second, independent source of rows. Verified live on 2026-12-04:
// turning to the last page at 100 rows/page rendered 2 new cards with no list request at all,
// because the page keeps earlier pages in its own store. Reading only API responses therefore
// ended the crawl at 200 of 302 rows and called the rest missing.
// Read through locators (never page.evaluate) to keep the "no scripting the site" rule.
async function readCards(page) {
  const cards = page.locator('.card-quote-news-contanier');
  const count = await cards.count().catch(() => 0);
  const rows = [];
  for (let i = 0; i < count; i++) {
    const card = cards.nth(i);
    const [symbol, date, time, headline, href] = await Promise.all([
      card.locator('.symbol-quote').first().innerText().catch(() => ''),
      card.locator('.date').first().innerText().catch(() => ''),
      card.locator('.time').first().innerText().catch(() => ''),
      card.locator('.card-quote-news-contanier-body').first().innerText().catch(() => ''),
      card.locator('a[href*="newsdetails?id="]').first().getAttribute('href').catch(() => ''),
    ]);
    rows.push({
      symbol: String(symbol).trim(),
      date: String(date).replace(/\s+/g, ' ').trim(),
      time: String(time).trim(),
      headline: String(headline).replace(/\s+/g, ' ').trim(),
      href: href || '',
    });
  }
  return rows;
}

/** Query params of the news-detail link a card carries (its share link embeds the real one). */
export function cardLinkParams(href) {
  const at = String(href || '').indexOf('newsdetails?');
  if (at < 0) return new URLSearchParams();
  return new URLSearchParams(String(href).slice(at + 'newsdetails?'.length));
}

const THAI_MONTHS = {
  'ม.ค.': 1, 'ก.พ.': 2, 'มี.ค.': 3, 'เม.ย.': 4, 'พ.ค.': 5, 'มิ.ย.': 6,
  'ก.ค.': 7, 'ส.ค.': 8, 'ก.ย.': 9, 'ต.ค.': 10, 'พ.ย.': 11, 'ธ.ค.': 12,
};

/** Bangkok calendar date (YYYY-MM-DD) of a card's date label: "ข่าววันนี้", "03 ธ.ค. 2569". */
export function parseThaiDateLabel(label, now) {
  const text = String(label || '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  if (text.includes('วันนี้')) return ymd(now);
  if (text.includes('เมื่อวาน')) return ymd(new Date(now.getTime() - DAY_MS));
  const m = /(\d{1,2})\s*([^\s\d]+)\s*(\d{4})/.exec(text);
  if (!m) return null;
  const month = THAI_MONTHS[m[2]];
  const day = Number(m[1]);
  const year = Number(m[3]) - 543; // Buddhist era → Gregorian
  if (!month || day < 1 || day > 31 || year < 2000 || year > 2100) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

/**
 * Turn scraped cards into NewsItems shaped like the API's, so the rest of the run is unchanged.
 * `baseUrl` comes from config (no SET host is hard-coded here).
 */
export function domRowsToItems(rows, now, baseUrl) {
  const out = [];
  for (const row of rows || []) {
    const params = cardLinkParams(row.href);
    const id = params.get('id');
    const day = parseThaiDateLabel(row.date, now);
    const hm = /^(\d{1,2}):(\d{2})$/.exec(String(row.time || '').trim());
    if (!id || !day || !hm) continue;
    const symbol = String(row.symbol || params.get('symbol') || '').trim();
    const hhmm = `${pad(Number(hm[1]))}:${hm[2]}`;
    out.push({
      id: String(id),
      datetime: `${day}T${hhmm}:00+07:00`,
      symbol,
      headline: String(row.headline || ''),
      tag: '',
      url: `${String(baseUrl || '').replace(/\/+$/, '')}/th/market/news-and-alert/newsdetails?id=${id}&symbol=${encodeURIComponent(symbol)}`,
      product: '',
    });
  }
  return out;
}

async function readListing(browser, config, window) {
  const context = await browser.newContext({ locale: 'th-TH' });
  const page = await context.newPage();
  const responses = [];
  page.on('response', async (res) => {
    if (!res.url().includes(LIST_API)) return;
    try {
      responses.push({ url: res.url(), json: await res.json() });
    } catch {
      // body not JSON: ignore
    }
  });

  const waitFor = async (predicate, since, timeoutMs) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const hit = responses.slice(since).find(predicate);
      if (hit) return hit;
      await sleep(250);
    }
    return null;
  };
  // The pager must reload the filtered list, not the page's other news widget
  // (that one loads with perPage=10 and no securityTypeIds).
  const isListPage = (r) => Boolean(r.json && r.json.paginateNews) && typesMatch(r.url, config.securityTypes);
  const isAnyListPage = (r) => Boolean(r.json && r.json.paginateNews);
  const matchesFilters = (r) => typesMatch(r.url, config.securityTypes) && rangeMatches(r.url, window);
  const press = (name) => retry(() => page.getByRole('button', { name, exact: true }).first().click({ timeout: 8000 }), config.retries, Math.max(config.delayMs, 1500));

  // ---- 1. URL query strategy (retried: the page sometimes renders without firing the request)
  const target = `${config.site.newsUrl}?source=company&securityType=${config.securityTypes.join(',')}&fromDate=${ymd(window.from)}&toDate=${ymd(window.to)}`;
  if (!target.startsWith(config.site.newsUrl)) throw new Error('Refusing to open a URL outside the news page');
  let method = 'url-query';
  let hit = null;
  for (let attempt = 1; attempt <= 2 && !hit; attempt++) {
    const since = responses.length;
    await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await acceptCookies(page);
    hit = await waitFor(matchesFilters, since, FIRST_PAGE_TIMEOUT);
    if (!hit && attempt < 2) await sleep(config.delayMs);
  }

  // ---- 2. UI fallback
  if (!hit) {
    method = 'ui-preset';
    const since = responses.length;
    await page.goto(config.site.newsUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await acceptCookies(page);
    await waitFor(() => true, since, 20000);
    await sleep(config.delayMs);
    for (const label of ['ETF', 'DR', presetFor(window)]) {
      await press(label);
      await sleep(config.delayMs);
    }
    const beforeSearch = responses.length;
    await press('ค้นหา');
    hit = await waitFor((r) => typesMatch(r.url, config.securityTypes) && r.json && r.json.paginateNews, beforeSearch, FIRST_PAGE_TIMEOUT);
  }
  if (!hit) throw new Error('News list did not load with the expected filters (S,L,X)');

  // ---- 3. widen the page size, then walk every page
  // Rows come from two independent sources: the list API responses the page fires, and the cards
  // it renders. Some page turns render new rows with no request at all (SET keeps earlier pages
  // in its own store), so waiting only for a response ended the crawl early on 2026-12-04.
  const collected = [];
  const take = (json) => collected.push(...parseNewsResponse(json));
  take(hit.json);
  const totalCount = (hit.json.paginateNews && hit.json.paginateNews.totalCount) || uniqueItems(collected).length;

  const maxPages = Math.max(1, config.maxListingPages ?? 40);
  const wanted = config.listingPageSize ?? 100;
  let pagesRead = 1;
  let stop = 'complete';
  let domFilled = 0;
  let pageSize = uniqueItems(collected).length;

  const snapshot = async () => {
    const raw = await readCards(page);
    const items = domRowsToItems(raw, window.to, config.site.baseUrl);
    const sig = items.length ? `${items[0].id}|${items[0].symbol}` : '';
    return { raw, items, sig };
  };
  // Count only rows the API did not already give us, so the log says how much came from the DOM.
  const addDom = (items) => {
    const before = uniqueItems(collected).length;
    collected.push(...items);
    return uniqueItems(collected).length - before;
  };
  const readTotal = () => uniqueItems(collected).length;

  let snap = await snapshot();
  domFilled += addDom(snap.items);

  const sizeSince = responses.length;
  const sizeResult = await selectPageSize(page, wanted);
  let sizeNote = sizeResult.method;
  if (sizeResult.pageSize) {
    const reloaded = await waitFor(isListPage, sizeSince, PAGE_TIMEOUT);
    if (reloaded) {
      take(reloaded.json);
      pageSize = sizeResult.pageSize;
    } else if (sizeResult.method.startsWith('selected')) {
      sizeNote = `${sizeResult.method}-no-response`;
    }
    // The wider page may be rendered from the store without a request: read the cards too.
    snap = await snapshot();
    domFilled += addDom(snap.items);
  }

  for (let n = 1; n < maxPages && readTotal() < totalCount; n++) {
    const targetPage = n + 1;
    await sleep(config.delayMs);
    await dismissOverlays(page);
    // A numbered button is what a visitor presses for a given page; "next" is the fallback for
    // pages the pager does not render as a button (it only shows a window of page numbers).
    let control = null;
    let how = '';
    const numbered = page.locator(`ul.pagination button[aria-label="Go to page ${targetPage}"]`).first();
    if ((await numbered.count().catch(() => 0)) > 0) {
      control = numbered;
      how = 'page';
    } else {
      for (const selector of NEXT_SELECTORS) {
        const candidate = page.locator(selector).first();
        if ((await candidate.count().catch(() => 0)) === 0) continue;
        const disabled = await candidate.getAttribute('aria-disabled').catch(() => null);
        if (disabled === 'true') break;
        control = candidate;
        how = 'next';
        break;
      }
    }
    if (!control) {
      stop = 'no-next-control';
      break;
    }

    const before = responses.length;
    const beforeSig = snap.sig;
    const click = await safeClick(page, control);
    if (!click) {
      stop = 'click-failed';
      break;
    }
    // A page turn counts as done when the list response arrives OR the rendered rows change.
    // SET is slow, so wait the full page timeout before calling it stuck.
    let reloaded = null;
    let after = null;
    const deadline = Date.now() + PAGE_TIMEOUT;
    while (Date.now() < deadline) {
      reloaded = responses.slice(before).find(isListPage) || responses.slice(before).find(isAnyListPage) || null;
      const s = await snapshot();
      if (s.sig && s.sig !== beforeSig) after = s;
      if (reloaded || after) break;
      await sleep(500);
    }
    if (!reloaded && !after) {
      stop = `stuck (${click}, p${targetPage} ${how})`;
      break;
    }
    const sizeBefore = readTotal();
    if (reloaded) take(reloaded.json);
    if (after) {
      domFilled += addDom(after.items);
      snap = after;
    } else {
      snap = await snapshot();
      domFilled += addDom(snap.items);
    }
    pagesRead++;
    if (readTotal() === sizeBefore) {
      stop = 'no-progress';
      break;
    }
  }
  if (stop === 'complete' && readTotal() < totalCount) stop = 'page-cap';

  const paginationLabels = await page
    .$$eval('ul.pagination [aria-label]', (els) => els.map((e) => e.getAttribute('aria-label')))
    .catch(() => []);

  const items = uniqueItems(collected);
  return {
    items,
    totalCount,
    complete: items.length >= totalCount,
    method,
    pageSize,
    pagesRead,
    stop,
    stopDetail: sizeNote,
    domFilled,
    paginationLabels,
    rawResponses: responses.map((r) => ({ url: r.url, json: r.json })),
  };
}

/** One-line diagnostics for the run log and the report (spec §9: no silent partial reads). */
export function describeListing(listing) {
  const { items, totalCount, pagesRead, pageSize, stop } = listing;
  const bits = [
    `rows=${items.length}/${totalCount}`,
    `pageSize=${pageSize ?? 'default'}`,
    `pages=${pagesRead}`,
    `stop=${stop}`,
  ];
  if (listing.stopDetail) bits.push(`sizing=${listing.stopDetail}`);
  if (listing.domFilled) bits.push(`filled=${listing.domFilled}`);
  if (listing.metaPass) bits.push(`meta=${listing.metaPass}`);
  return bits.join(' ');
}

/**
 * Page sizes to try, in order. SET's list keeps pages in the app's own store and sometimes
 * renders the next page without asking the server again, so a fresh browser at the same page
 * size repeats the same gap. Changing the size invalidates that store, which makes the retry
 * a real re-read (verified 2026-12-04: 100 rows/page missed page 3, 50 rows/page read all 6).
 */
export function attemptSizes(wanted, attempts = 3) {
  const plan = [wanted, Math.max(20, Math.floor(wanted / 2)), 20];
  return [...new Set(plan)].slice(0, Math.max(1, attempts));
}

/**
 * Rows read from the rendered cards carry no tag/product, because the page answered that turn
 * from its own store instead of asking the server. A later pass that does get API rows can fill
 * those fields back in, which is what the NAV handling and the DR grouping depend on.
 */
export function mergeMetadata(items, apiItems) {
  const map = new Map();
  for (const a of apiItems || []) {
    if (a && (a.tag || a.product)) map.set(newsKey(a), a);
  }
  if (!map.size) return items;
  return items.map((it) => {
    const a = map.get(newsKey(it));
    if (!a) return it;
    return {
      ...it,
      tag: a.tag || it.tag,
      product: a.product || it.product,
      datetime: a.datetime || it.datetime,
      url: a.url || it.url,
      headline: a.headline || it.headline,
    };
  });
}

/** Read every news item in `window` for the configured security types. */
export async function fetchListing(config, window) {
  const plan = attemptSizes(config.listingPageSize ?? 100, config.listingRetries ?? 3);
  let best = null;
  let lastError = null;
  for (const size of plan) {
    const browser = await chromium.launch();
    try {
      const listing = await readListing(browser, { ...config, listingPageSize: size }, window);
      if (listing.complete) {
        best = listing;
        break; // still fall through to the metadata pass below
      }
      if (!best || listing.items.length > best.items.length) best = listing;
    } catch (e) {
      lastError = e;
    } finally {
      await browser.close();
    }
    await sleep(Math.max(config.delayMs, 1500));
  }
  if (best) {
    // A complete read that came mostly from the rendered cards has no tag/product: run one more
    // pass at the default 20 rows/page, where the page asks the server for every page, and copy
    // the metadata onto those rows. Grouping, NAV handling and the DR buckets need it.
    const missing = best.items.filter((i) => !i.tag && !i.product).length;
    if (best.complete && missing > best.items.length * 0.2) {
      const browser = await chromium.launch();
      try {
        const meta = await readListing(browser, { ...config, listingPageSize: 20 }, window);
        best = { ...best, items: mergeMetadata(best.items, meta.items), metaPass: `${meta.items.length} rows` };
      } catch (e) {
        best = { ...best, metaPass: `failed: ${e.message}` };
      } finally {
        await browser.close();
      }
    }
    return best;
  }
  throw lastError || new Error('News list could not be read');
}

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
import { parseNewsResponse, uniqueItems } from './news.js';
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

/** Read the arrow position the pager is currently on (1-based), for progress checks. */
async function activePage(page) {
  try {
    const label = await page.locator('ul.pagination [aria-checked="true"]').first().getAttribute('aria-label', { timeout: 3000 });
    const n = Number(/(\d+)/.exec(label || '')?.[1]);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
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
  const collected = [];
  const take = (json) => collected.push(...parseNewsResponse(json));
  take(hit.json);
  const totalCount = (hit.json.paginateNews && hit.json.paginateNews.totalCount) || uniqueItems(collected).length;

  const maxPages = Math.max(1, config.maxListingPages ?? 40);
  const wanted = config.listingPageSize ?? 100;
  let pagesRead = 1;
  let stop = 'complete';
  let pageSize = uniqueItems(collected).length;

  const sizeSince = responses.length;
  const sizeResult = await selectPageSize(page, wanted);
  let sizeNote = sizeResult.method;
  if (sizeResult.pageSize) {
    const reloaded = await waitFor(isListPage, sizeSince, PAGE_TIMEOUT);
    if (reloaded) {
      collected.length = 0;
      take(reloaded.json);
      pageSize = sizeResult.pageSize;
    } else if (sizeResult.method.startsWith('selected')) {
      sizeNote = `${sizeResult.method}-no-response`;
    }
  }
  const readTotal = () => uniqueItems(collected).length;

  for (let n = 1; n < maxPages && readTotal() < totalCount; n++) {
    await sleep(config.delayMs);
    await dismissOverlays(page);
    let next = null;
    for (const selector of NEXT_SELECTORS) {
      const candidate = page.locator(selector).first();
      if ((await candidate.count()) === 0) continue;
      const disabled = await candidate.getAttribute('aria-disabled').catch(() => null);
      const ariaDisabled = await candidate.getAttribute('disabled').catch(() => null);
      if (disabled === 'true' || ariaDisabled === 'true') {
        stop = 'next-disabled';
        next = null;
        break;
      }
      next = candidate;
      break;
    }
    if (stop === 'next-disabled') break;
    if (!next) {
      stop = 'no-next-control';
      break;
    }
    const pageBeforeClick = await activePage(page);
    const before = responses.length;
    const click = await safeClick(page, next);
    if (!click) {
      stop = 'click-failed';
      break;
    }
    // A slow page is normal: wait for the list response, and if the pager did move but the
    // answer is cached (no request at all), look for a numbered page button instead.
    let reloaded = await waitFor(isListPage, before, PAGE_TIMEOUT);
    if (!reloaded) reloaded = await waitFor(isAnyListPage, before, 5000);
    if (!reloaded) {
      const pageAfter = await activePage(page);
      if (pageBeforeClick !== null && pageAfter === pageBeforeClick) {
        stop = `no-page-change (${click})`;
        break;
      }
      stop = `cached-page (${click}, p${pageAfter ?? '?'})`;
      break;
    }
    const sizeBefore = readTotal();
    take(reloaded.json);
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

/** Read every news item in `window` for the configured security types. */
export async function fetchListing(config, window) {
  const plan = attemptSizes(config.listingPageSize ?? 100, config.listingRetries ?? 3);
  let best = null;
  let lastError = null;
  for (const size of plan) {
    const browser = await chromium.launch();
    try {
      const listing = await readListing(browser, { ...config, listingPageSize: size }, window);
      if (listing.complete) return listing;
      if (!best || listing.items.length > best.items.length) best = listing;
    } catch (e) {
      lastError = e;
    } finally {
      await browser.close();
    }
    await sleep(Math.max(config.delayMs, 1500));
  }
  if (best) return best;
  throw lastError || new Error('News list could not be read');
}

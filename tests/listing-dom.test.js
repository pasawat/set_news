// Tests for the 2026-12-04 DOM fallback: SET renders some page turns without any list request,
// so rows are also read from the rendered cards. These cover the pure parts of that path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardLinkParams, describeListing, domRowsToItems, mergeMetadata, parseThaiDateLabel } from '../src/listing.js';
import { newsKey, uniqueItems } from '../src/news.js';

// 2026-12-04 10:23 Bangkok
const NOW = new Date('2026-12-04T03:23:00Z');
const BASE = 'https://www.set.or.th';
const share = (id, symbol, title) =>
  `https://www.facebook.com/sharer.php?u=${BASE}/th/market/news-and-alert/newsdetails?id=${id}&symbol=${symbol}&t=${encodeURIComponent(title)}`;

test('a card date label resolves to the Bangkok calendar date', () => {
  assert.equal(parseThaiDateLabel('ข่าววันนี้', NOW), '2026-12-04');
  assert.equal(parseThaiDateLabel('03 ธ.ค. 2569', NOW), '2026-12-03', 'Buddhist year 2569 is 2026');
  assert.equal(parseThaiDateLabel('31 ธ.ค. 2568', NOW), '2025-12-31');
  assert.equal(parseThaiDateLabel('1 ม.ค. 2570', NOW), '2027-01-01', 'single-digit day and January');
  assert.equal(parseThaiDateLabel('เมื่อวาน', NOW), '2026-12-03');
});

test('an unreadable date label yields null instead of a wrong date', () => {
  assert.equal(parseThaiDateLabel('', NOW), null);
  assert.equal(parseThaiDateLabel('ข่าว', NOW), null);
  assert.equal(parseThaiDateLabel('xx ธ.ค. 2569', NOW), null);
  assert.equal(parseThaiDateLabel('03 foo 2569', NOW), null);
  assert.equal(parseThaiDateLabel('03 ธ.ค. 1234', NOW), null, 'a non-Buddhist year is not guessed');
});

test('the news id and symbol are read out of the card share link', () => {
  const params = cardLinkParams(share('108383611', 'XIAOMI80', 'แจ้งข้อมูล'));
  assert.equal(params.get('id'), '108383611');
  assert.equal(params.get('symbol'), 'XIAOMI80');
  assert.equal(cardLinkParams('').get('id'), null, 'a card without a share link yields no id');
});

test('a scraped card becomes a NewsItem with a Bangkok timestamp', () => {
  const [item] = domRowsToItems(
    [{ href: share('108383611', 'XIAOMI80', 'x'), symbol: 'XIAOMI80', date: '03 ธ.ค. 2569', time: '17:03', headline: 'แจ้งข้อมูล' }],
    NOW,
    BASE,
  );
  assert.deepEqual(item, {
    id: '108383611',
    datetime: '2026-12-03T17:03:00+07:00',
    symbol: 'XIAOMI80',
    headline: 'แจ้งข้อมูล',
    tag: '',
    url: `${BASE}/th/market/news-and-alert/newsdetails?id=108383611&symbol=XIAOMI80`,
    product: '',
  });
});

test('card times are zero-padded and impossible times are dropped', () => {
  const items = domRowsToItems(
    [
      { href: share('1', 'A', 'h'), symbol: 'A', date: 'ข่าววันนี้', time: '9:05', headline: 'h' },
      { href: share('2', 'B', 'h'), symbol: 'B', date: 'ข่าววันนี้', time: '--', headline: 'h' },
      { href: share('3', 'C', 'h'), symbol: 'C', date: 'ข่าววันนี้', time: '', headline: 'h' },
      { href: '', symbol: 'D', date: 'ข่าววันนี้', time: '10:00', headline: 'h' },
    ],
    NOW,
    BASE,
  );
  assert.equal(items.length, 1, 'no id, no time or no date means the row cannot be trusted');
  assert.equal(items[0].datetime, '2026-12-04T09:05:00+07:00');
});

test('the symbol comes from the card text when the share link lacks it', () => {
  const [item] = domRowsToItems(
    [{ href: `${BASE}/x/newsdetails?id=77`, symbol: 'PTT', date: 'ข่าววันนี้', time: '08:00', headline: 'h' }],
    NOW,
    BASE,
  );
  assert.equal(item.symbol, 'PTT');
  assert.match(item.url, /symbol=PTT$/);
});

test('rows read from the page and rows read from the API de-duplicate by id and symbol', () => {
  const fromApi = [{ id: '9', symbol: 'PTT', datetime: '2026-12-03T17:03:14+07:00', headline: 'api', tag: 'nav', url: 'u', product: 'p' }];
  const fromDom = domRowsToItems(
    [{ href: share('9', 'PTT', 'dom'), symbol: 'PTT', date: '03 ธ.ค. 2569', time: '17:03', headline: 'dom' }],
    NOW,
    BASE,
  );
  const merged = uniqueItems([...fromApi, ...fromDom]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].headline, 'api', 'the API row keeps its tag and exact seconds');
  assert.equal(newsKey(merged[0]), '9|PTT');
});

test('the run log says how many rows came from the rendered page', () => {
  const line = describeListing({ items: new Array(302), totalCount: 302, pagesRead: 4, pageSize: 100, stop: 'complete', domFilled: 2 });
  assert.equal(line, 'rows=302/302 pageSize=100 pages=4 stop=complete filled=2');
  const plain = describeListing({ items: new Array(302), totalCount: 302, pagesRead: 4, pageSize: 100, stop: 'complete', domFilled: 0 });
  assert.equal(plain, 'rows=302/302 pageSize=100 pages=4 stop=complete', 'nothing extra when the API covered every row');
});

test('a metadata pass restores tag and product on rows that came from the rendered page', () => {
  const domRow = { id: '77', symbol: 'GLD', datetime: '2026-12-03T19:08:00+07:00', headline: 'รายงานมูลค่าสินทรัพย์สุทธิ', tag: '', url: 'u1', product: '' };
  const other = { id: '78', symbol: 'PTT', datetime: '2026-12-03T19:09:00+07:00', headline: 'h', tag: '', url: 'u2', product: '' };
  const apiRow = { id: '77', symbol: 'GLD', datetime: '2026-12-03T19:08:31+07:00', headline: 'รายงานมูลค่าสินทรัพย์สุทธิ', tag: 'nav', url: 'u1', product: 'L' };
  const merged = mergeMetadata([domRow, other], [apiRow]);
  assert.equal(merged[0].tag, 'nav');
  assert.equal(merged[0].product, 'L');
  assert.equal(merged[0].datetime, '2026-12-03T19:08:31+07:00', 'the API timestamp keeps its seconds');
  assert.deepEqual(merged[1], other, 'a row the API did not answer keeps what it had');
  assert.deepEqual(mergeMetadata([domRow], []), [domRow], 'no API rows means no change');
});

test('the run log mentions the metadata pass when one ran', () => {
  const line = describeListing({ items: new Array(302), totalCount: 302, pagesRead: 4, pageSize: 100, stop: 'complete', domFilled: 280, metaPass: '302 rows' });
  assert.match(line, /meta=302 rows$/);
});

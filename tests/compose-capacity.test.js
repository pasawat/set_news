// Tests for the 2026-12-04 LINE capacity change: cards are filled by measured size with one
// line per news item, instead of a fixed 12 lines per family / 15 per category.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composeCards } from '../src/compose.js';
import { buildCarousel, bubbleChars, FLEX, PALETTE } from '../src/line.js';
import { newsKey } from '../src/news.js';

const URL_ = (id, sym) => `https://www.set.or.th/th/market/news-and-alert/newsdetails?id=${id}&symbol=${sym}`;
const row = (i, o = {}) => ({
  id: String(2000 + i),
  datetime: '2026-12-03T19:00:00+07:00',
  symbol: `CAP${i}`,
  headline: `ประกาศข่าวที่ ${i}`,
  tag: '',
  product: 'S',
  url: URL_(2000 + i, `CAP${i}`),
  ...o,
});
const sum = (key, text) => ({ key, status: 'ok', text, unverified: [], usage: { inputTokens: 1, outputTokens: 1 } });
const REPORT = 'https://github.com/pasawat/set_news/blob/data/reports/2026-12-04.md';

function many(n, textOf = (r) => `สรุปข่าว ${r.symbol} หนึ่งบรรทัด`) {
  const rows = Array.from({ length: n }, (_, i) => row(i + 1));
  return {
    window: { from: new Date('2026-12-03T09:30:00Z'), to: new Date('2026-12-04T00:30:00Z') },
    runAt: new Date('2026-12-04T00:30:00Z'),
    items: rows,
    groups: [],
    singles: rows,
    summaries: Object.fromEntries(rows.map((r) => [newsKey(r), sum(newsKey(r), textOf(r))])),
    details: {},
    overflowIds: [],
  };
}

test('a card uses the room it really has: more than the old 12 lines when the text is short', () => {
  const cards = composeCards(many(60), REPORT);
  const navy = cards.find((c) => c.color === PALETTE.navy);
  const bullets = navy.lines.filter((l) => l.startsWith('•'));
  assert.ok(bullets.length > 12, `expected the card to hold more than 12 bullets, got ${bullets.length}`);
  assert.equal(bullets.length, 60, 'all 60 short one-line bullets fit');
});

test('every news item is exactly one line (no line survives with a newline inside)', () => {
  const cards = composeCards(many(40, (r) => `บรรทัดแรกของ ${r.symbol}\nบรรทัดที่สองไม่ควรปรากฏ`), REPORT);
  const bullets = cards.flatMap((c) => c.lines.filter((l) => l.startsWith('•')));
  assert.ok(bullets.length > 0);
  for (const line of bullets) assert.equal(line.includes('\n'), false, `multi-line bullet: ${line}`);
  assert.match(JSON.stringify(cards), /บรรทัดแรกของ CAP3/);
  assert.doesNotMatch(JSON.stringify(cards), /บรรทัดที่สองไม่ควรปรากฏ/);
});

test('when the card is full the rest is counted, not silently dropped', () => {
  const long = (r) => `${'ก'.repeat(120)} ${r.symbol}`;
  const cards = composeCards(many(400, long), REPORT);
  const navy = cards.find((c) => c.color === PALETTE.navy);
  const tail = navy.lines.find((l) => l.startsWith('… และอีก'));
  assert.ok(tail, 'a "… และอีก N รายการ" tail must appear');
  const shown = navy.lines.filter((l) => l.startsWith('•')).length;
  const counted = Number(tail.replace(/[^\d]/g, ''));
  assert.ok(shown + counted >= 300, `shown ${shown} + counted ${counted} must cover the rows that fit nowhere`);
});

test('no bubble ever exceeds the LINE limit, whatever the volume', () => {
  for (const n of [10, 60, 200, 400]) {
    const message = buildCarousel(composeCards(many(n), REPORT));
    assert.ok(message.contents.contents.length <= FLEX.maxBubbles);
    for (const bubble of message.contents.contents) {
      assert.ok(bubbleChars(bubble) <= FLEX.maxBubbleChars, `${n} rows → ${bubbleChars(bubble)} chars`);
    }
  }
});

test('the overview counts stay at the top of the navy card with the bullets below', () => {
  const cards = composeCards(many(30), REPORT);
  const navy = cards.find((c) => c.color === PALETTE.navy);
  assert.match(navy.lines[0], /ช่วง/);
  assert.match(navy.lines[1], /ทั้งหมด 30 ข่าว/);
  assert.match(navy.lines[2], /ไฟล์แนบ/);
  assert.equal(navy.lines[3], '', 'a blank line separates the counts from the bullets');
  assert.ok(navy.lines[4].startsWith('•'));
});

test('the unverified-number flag stays on the item line in compact mode', () => {
  const rows = [row(1)];
  const key = newsKey(rows[0]);
  const cards = composeCards(
    {
      window: { from: new Date('2026-12-03T09:30:00Z'), to: new Date('2026-12-04T00:30:00Z') },
      runAt: new Date('2026-12-04T00:30:00Z'),
      items: rows,
      groups: [],
      singles: rows,
      summaries: { [key]: { key, status: 'ok', text: 'ราคา 9.99 บาท', unverified: ['9.99'], usage: { inputTokens: 1, outputTokens: 1 } } },
      details: {},
      overflowIds: [],
    },
    REPORT,
  );
  assert.match(JSON.stringify(cards), /ตัวเลขยังไม่ยืนยัน/);
});

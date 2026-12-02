import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composeReport, composeCards, composeEmpty, colorFor } from '../src/compose.js';
import { buildCarousel, bubbleChars, FLEX, PALETTE } from '../src/line.js';
import { newsKey } from '../src/news.js';
import { DR_CATEGORY, SEC59_CATEGORY, SEC59_TEMPLATE, RISK_CATEGORY } from '../src/group.js';

const URL = (id, sym) => `https://www.set.or.th/th/market/news-and-alert/newsdetails?id=${id}&symbol=${sym}`;
const row = (o) => ({ id: '1', datetime: '2026-11-04T08:02:54+07:00', symbol: 'AAA', headline: 'ข่าวทั่วไป', tag: '', product: 'S', ...o, url: URL(o.id || '1', o.symbol || 'AAA') });
const ZIP = 'https://weblink.set.or.th/dat/news/202611/fin.zip';

const fin = row({ id: '10', symbol: 'SPG', tag: 'financial-statement', headline: 'งบการเงิน ไตรมาสที่ 3/2569 (สอบทานแล้ว)' });
const gen = row({ id: '11', symbol: 'GEN', headline: 'ข่าวทั่วไป ราคา 7.25' });
const nav = row({ id: '12', symbol: 'CHINA', tag: 'nav', product: 'L', headline: 'รายงานมูลค่าสินทรัพย์สุทธิ', datetime: '2026-11-03T22:21:00+07:00' });
const bad = row({ id: '13', symbol: 'BAD', headline: 'ข่าวอ่านไม่ได้' });
const ovf = row({ id: '14', symbol: 'OVF', headline: 'ข่าวเกินเพดาน' });
const xss = row({ id: '15', symbol: 'XSS', headline: '<script>alert(1)</script> & "q"' });
const div = row({ id: '16', symbol: 'DIV', headline: 'ประกาศจ่ายเงินปันผล ประจำปี 2569 (XD)' });
const DR_T = 'แจ้งข้อมูลการถือครองหลักทรัพย์อ้างอิงต่างประเทศ';
const drs = Array.from({ length: 7 }, (_, i) => row({ id: '99', symbol: `DR${i}80`, product: 'X', headline: DR_T }));
const group = { template: DR_T, category: DR_CATEGORY, items: drs, sampleIds: drs.slice(0, 3).map(newsKey) };
const sec59 = Array.from({ length: 3 }, (_, i) => row({ id: String(700 + i), symbol: `SEC${i}`, headline: 'รายงานการเปลี่ยนแปลงการถือหลักทรัพย์ของผู้บริหาร (แบบ 59)' }));
const sec59Group = { template: SEC59_TEMPLATE, category: SEC59_CATEGORY, items: sec59, sampleIds: sec59.map(newsKey) };

const sum = (key, status, text, unverified = []) => ({ key, status, text, unverified, usage: { inputTokens: 10, outputTokens: 5 } });
const det = (key, o = {}) => ({ id: key, ok: true, text: '', attachments: [], attachmentOnly: false, ...o });

function input(over = {}) {
  const singles = [fin, gen, nav, bad, ovf, xss, div];
  return {
    window: { from: new Date('2026-11-03T09:30:00Z'), to: new Date('2026-11-04T00:30:00Z') },
    runAt: new Date('2026-11-04T00:30:00Z'),
    items: [...singles, ...drs, ...sec59],
    groups: [sec59Group, group],
    singles,
    summaries: {
      [newsKey(fin)]: sum(newsKey(fin), 'attachment_only', 'งบการเงิน — เนื้อหาอยู่ในไฟล์แนบ — ไม่ได้อ่าน'),
      [newsKey(gen)]: sum(newsKey(gen), 'ok', 'สรุปข่าวทั่วไป ราคา 7.25 บาท', ['7.25']),
      [newsKey(nav)]: sum(newsKey(nav), 'ok', 'NAV 6.71 บาทต่อหน่วย'),
      [newsKey(bad)]: sum(newsKey(bad), 'unreadable', 'อ่านหน้าข่าวไม่สำเร็จ: timeout'),
      [newsKey(xss)]: sum(newsKey(xss), 'ok', 'สรุป <b>x</b>'),
      [newsKey(div)]: sum(newsKey(div), 'ok', 'จ่ายปันผลหุ้นละ 0.50 บาท'),
      [DR_T]: sum(DR_T, 'ok', 'ประกาศแบบฟอร์มเดียวกัน\n(อ่านเนื้อหาจริง 3 จาก 7 ข่าว)'),
      [SEC59_TEMPLATE]: sum(SEC59_TEMPLATE, 'ok', 'ผู้บริหารมีการเปลี่ยนแปลงการถือหลักทรัพย์\n(อ่านเนื้อหาจริง 3 จาก 3 ข่าว)'),
    },
    details: {
      [newsKey(fin)]: det(newsKey(fin), { attachmentOnly: true, attachments: [{ text: 'รายละเอียดแบบเต็ม', href: ZIP }] }),
      [newsKey(nav)]: det(newsKey(nav), { text: 'ชื่อ : กองทุนเปิด จีน (CHINA)\nข้อมูล ณ วันที่ : 03 พ.ย. 2569\nมูลค่าหน่วย (บาทต่อหน่วย) : 6.7100\nมูลค่าทรัพย์สินสุทธิ (บาท) : 242,243,547.33' }),
    },
    overflowIds: [newsKey(ovf)],
    cost: { inputTokens: 1000, outputTokens: 200 },
    ...over,
  };
}
const REPORT = 'https://github.com/pasawat/set_news/blob/data/reports/2026-11-04.md';

test('status header counts every class of news', () => {
  const { markdown } = composeReport(input());
  assert.match(markdown, /ข่าวทั้งหมด 17/);          // 7 singles + 7 DR + 3 form 59
  assert.match(markdown, /สรุปได้ 14/);              // gen + nav + xss + div + 7 DR + 3 form 59
  assert.match(markdown, /อยู่ในไฟล์แนบ 1/);
  assert.match(markdown, /อ่านไม่ได้ 1/);
  assert.match(markdown, /เกินเพดาน 1/);
  assert.match(markdown, /ตัวเลขยังไม่ยืนยัน 1/);
});

test('only categories that have news appear; empty tag lands in อื่นๆ', () => {
  const { markdown } = composeReport(input());
  for (const c of ['งบการเงิน', 'ปันผล', 'อื่นๆ', 'NAV ETF', 'DR แบบฟอร์ม', 'สรุปแบบ 59']) assert.match(markdown, new RegExp(`## ${c}`));
  assert.doesNotMatch(markdown, /## ประชุมผู้ถือหุ้น/);
});

test('every news row appears with its link, including the DR rows, the form 59 rows, the overflow row and the unreadable row', () => {
  const { markdown, html } = composeReport(input());
  for (const r of input().items) {
    assert.ok(markdown.includes(r.url), `markdown missing ${r.url}`);
    assert.ok(html.includes(r.url.replaceAll('&', '&amp;')), `html missing ${r.url}`);
  }
  for (const r of drs) assert.ok(markdown.includes(r.symbol));
  for (const r of sec59) assert.ok(markdown.includes(r.symbol));
});

test('every standalone row shows its time and symbol', () => {
  const { markdown } = composeReport(input());
  assert.match(markdown, /22:21/);
  assert.match(markdown, /08:02/);
  assert.match(markdown, /SPG/);
});

test('overflow rows are listed as headline + link with an explanation', () => {
  const { markdown } = composeReport(input());
  assert.match(markdown, /ข่าวเกินเพดาน/);
  assert.match(markdown, /เกินเพดาน/);
  assert.match(markdown, /ไม่ได้อ่านเนื้อหา/);
});

test('unverified numbers are shown in red with a warning; attachment-only news in amber with the file link as text', () => {
  const { html } = composeReport(input());
  assert.match(html, /#C62828/);
  assert.match(html, /ตัวเลขยังไม่ยืนยัน/);
  assert.match(html, /7\.25/);
  assert.match(html, /#8A5A00/);
  assert.ok(html.includes(ZIP));
});

test('the report uses the standard financial palette and no old corporate colours', () => {
  const { html } = composeReport(input());
  for (const c of ['#1B365D', '#006D77', '#2E7D32', '#C62828']) assert.ok(html.includes(c), c);
  for (const old of ['#306FC7', '#F6C24A', '#43938F', '#DA3832']) assert.equal(html.includes(old), false, old);
});

test('one accent colour per news class', () => {
  assert.equal(colorFor('อื่นๆ'), PALETTE.navy);
  assert.equal(colorFor('งบการเงิน'), PALETTE.navy);
  assert.equal(colorFor('NAV ETF'), PALETTE.teal);
  assert.equal(colorFor(DR_CATEGORY), PALETTE.teal);
  assert.equal(colorFor('ปันผล'), PALETTE.green);
  assert.equal(colorFor('เพิ่มทุน/M&A'), PALETTE.green);
  assert.equal(colorFor(SEC59_CATEGORY), PALETTE.red);
  assert.equal(colorFor(RISK_CATEGORY), PALETTE.red);
  assert.equal(colorFor('หมวดใหม่ที่ยังไม่รู้จัก'), PALETTE.navy);
});

test('dynamic text is HTML-escaped', () => {
  const { html } = composeReport(input());
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<b>x<\/b>/);
});

test('NAV ETF rows become a table of symbol, NAV per unit and data date taken from the page text', () => {
  const { markdown } = composeReport(input());
  assert.match(markdown, /\|\s*CHINA\s*\|\s*6\.7100\s*\|\s*03 พ\.ย\. 2569\s*\|/);
});

test('the DR group states how many were read and lists every symbol', () => {
  const { markdown } = composeReport(input());
  assert.match(markdown, /7 ข่าว/);
  assert.match(markdown, /อ่านเนื้อหาจริง 3 จาก 7 ข่าว/);
});

test('cost estimate is printed at the end of the report', () => {
  const { markdown } = composeReport(input());
  assert.match(markdown, /input 1,?000/i);
});

test('composeEmpty is a short message with the Thai-time window', () => {
  const [msg] = composeEmpty(input(), REPORT);
  assert.match(msg, /ไม่มีข่าวใหม่/);
  assert.match(msg, /03\/11\/2026 16:30/);
  assert.match(msg, /04\/11\/2026 07:30/);
});

test('the empty-day message has no report link (no report is written that day)', () => {
  const [msg] = composeEmpty(input(), REPORT);
  assert.doesNotMatch(msg, /https?:\/\//);
});

// ---- LINE cards
test('the digest is a 5-card carousel: overview on the navy card, report card last', () => {
  const cards = composeCards(input(), REPORT);
  assert.equal(cards.length, FLEX.maxBubbles);
  assert.equal(cards[0].color, PALETTE.navy);
  const json = JSON.stringify(cards[0].lines);
  assert.match(json, /ทั้งหมด 17 ข่าว/);
  assert.match(json, /ตัวเลขยังไม่ยืนยัน/);
  assert.match(json, /ช่วง/);
  assert.equal(cards[cards.length - 1].title, 'รายงานฉบับเต็ม');
});

test('one card per news class, in the standard financial palette', () => {
  const cards = composeCards(input(), REPORT);
  const titles = cards.map((c) => c.title);
  assert.match(titles[1], /DR & ETF/);
  assert.equal(cards[1].color, PALETTE.teal);
  assert.match(titles[2], /สิทธิประโยชน์/);
  assert.equal(cards[2].color, PALETTE.green);
  assert.match(titles[3], /ความเสี่ยง/);
  assert.equal(cards[3].color, PALETTE.red);
  assert.equal(cards[4].color, PALETTE.navy);
});

test('a family card carries the bullets of every category it groups', () => {
  const cards = composeCards(input(), REPORT);
  const teal = cards.find((c) => c.color === PALETTE.teal);
  assert.match(JSON.stringify(teal.lines), /NAV ETF/);
  assert.match(JSON.stringify(teal.lines), /DR แบบฟอร์ม/);
  const red = cards.find((c) => c.color === PALETTE.red);
  assert.match(JSON.stringify(red.lines), /สรุปแบบ 59/);
  const green = cards.find((c) => c.color === PALETTE.green);
  assert.match(JSON.stringify(green.lines), /ปันผล/);
});

test('a run with only form 59 news still gets an overview card and a report card', () => {
  const cards = composeCards(input({ singles: [], groups: [sec59Group], items: [...sec59] }), REPORT);
  assert.equal(cards.length, 3); // overview + red form 59 card + report
  assert.match(cards[0].title, /สรุปข่าว SET/);
  assert.equal(cards[0].lines[1], 'ทั้งหมด 3 ข่าว · สรุปได้ 3');
  assert.equal(cards[1].color, PALETTE.red);
  assert.equal(cards[2].button.uri, REPORT);
});

test('the full report link is a button on the LAST card only', () => {
  const cards = composeCards(input(), REPORT);
  const last = cards[cards.length - 1];
  assert.equal(last.button.uri, REPORT);
  assert.match(last.button.label, /รายงาน/);
  for (const card of cards.slice(0, -1)) assert.equal(card.button, undefined);
  assert.ok(last.lines.some((l) => l.includes(REPORT)));
});

test('warnings from the run appear in the overview lines', () => {
  const cards = composeCards(input(), REPORT, { warnings: ['อ่านรายการข่าวได้ไม่ครบ (400 จาก 464 รายการ)'] });
  assert.match(JSON.stringify(cards[0].lines), /อ่านรายการข่าวได้ไม่ครบ/);
});

test('the built carousel respects LINE limits: 5 bubbles, 4,200 characters each', () => {
  const message = buildCarousel(composeCards(input(), REPORT));
  assert.equal(message.contents.contents.length, 5);
  for (const bubble of message.contents.contents) assert.ok(bubbleChars(bubble) <= FLEX.maxBubbleChars, String(bubbleChars(bubble)));
  assert.ok(message.altText.length > 0 && message.altText.length <= 400);
});

test('a huge number of announcements still produces a sendable carousel', () => {
  const many = Array.from({ length: 200 }, (_, i) => row({ id: `5${i}`, symbol: `BIG${i}`, headline: `ข่าวยาว ${'ก'.repeat(120)}` }));
  const summaries = Object.fromEntries(many.map((m) => [newsKey(m), sum(newsKey(m), 'ok', `${'ก'.repeat(300)}`)]));
  const message = buildCarousel(composeCards(input({ singles: many, groups: [], items: many, summaries }), REPORT));
  for (const bubble of message.contents.contents) assert.ok(bubbleChars(bubble) <= FLEX.maxBubbleChars);
});

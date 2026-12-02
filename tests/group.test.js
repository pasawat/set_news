import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeHeadline, categorize, groupItems, isSec59,
  DR_CATEGORY, SEC59_CATEGORY, SEC59_TEMPLATE, RISK_CATEGORY, CATEGORY_ORDER,
} from '../src/group.js';
import { newsKey } from '../src/news.js';

const item = (o) => ({ id: '1', datetime: '', symbol: 'S', headline: 'h', tag: '', url: '', product: 'S', ...o });
const DR_HEADLINE = 'แจ้งข้อมูลการถือครองหลักทรัพย์อ้างอิงต่างประเทศ (Underlying)';
const drItems = (n, headline = DR_HEADLINE, prefix = 'DR') =>
  Array.from({ length: n }, (_, i) => item({ id: '107312501', symbol: `${prefix}${i}80`, product: 'X', headline }));

// Realistic form 59 headlines: the wording around the form name changes per company.
const SEC59 = [
  'รายงานการเปลี่ยนแปลงการถือหลักทรัพย์ของผู้บริหาร (แบบ 59)',
  'สรุปแบบ 59 ผู้บริหาร ซื้อหุ้นสามัญ 100,000 หุ้น',
  'แบบ 59 รายงานการเปลี่ยนแปลงการถือหลักทรัพย์และสัญญาซื้อขายล่วงหน้าของผู้บริหาร',
];
const sec59Items = (n = 3) =>
  Array.from({ length: n }, (_, i) => item({ id: String(700 + i), symbol: `SEC${i}`, headline: SEC59[i % SEC59.length] }));

test('normalizeHeadline strips ticker-like tokens, numbers and dates but keeps the wording', () => {
  assert.equal(
    normalizeHeadline('แจ้งข้อมูลการถือครอง ABBV80 ณ วันที่ 31/10/2569 จำนวน 1,234 หน่วย'),
    'แจ้งข้อมูลการถือครอง ณ วันที่ จำนวน หน่วย',
  );
  assert.equal(normalizeHeadline('แบบรายงานผลการใช้สิทธิของ TAKUNI-W2 (F53-5) ครั้งที่ 4'), 'แบบรายงานผลการใช้สิทธิของ ครั้งที่');
  assert.equal(normalizeHeadline(DR_HEADLINE), DR_HEADLINE);
});

test('categorize uses the tag first, then headline keywords, else อื่นๆ', () => {
  assert.equal(categorize(item({ tag: 'nav' })), 'NAV ETF');
  assert.equal(categorize(item({ tag: 'financial-statement' })), 'งบการเงิน');
  assert.equal(categorize(item({ headline: 'ประกาศจ่ายเงินปันผล ประจำปี 2569' })), 'ปันผล');
  assert.equal(categorize(item({ headline: 'มติที่ประชุมผู้ถือหุ้น (แก้ไข)' })), 'ประชุมผู้ถือหุ้น');
  assert.equal(categorize(item({ headline: 'แจ้งการเพิ่มทุนจดทะเบียน' })), 'เพิ่มทุน/M&A');
  assert.equal(categorize(item({ headline: 'แจ้งการเข้าซื้อกิจการ' })), 'เพิ่มทุน/M&A');
  assert.equal(categorize(item({ headline: 'แจ้งมติประชุมกรรมการ ครั้งที่ 4/2569' })), 'ฝ่ายบริหาร');
  assert.equal(categorize(item({ headline: 'แต่งตั้งผู้บริหารระดับสูง' })), 'ฝ่ายบริหาร');
});

test('form 59 news is its own category, ahead of the generic executive keywords', () => {
  for (const headline of SEC59) assert.equal(categorize(item({ headline })), SEC59_CATEGORY, headline);
  assert.equal(isSec59(SEC59[0]), true);
  assert.equal(isSec59('แบบรายงานผลการใช้สิทธิของ TAKUNI-W2 (F53-5)'), false, 'form 53 is not form 59');
  assert.equal(isSec59('ข่าวทั่วไป'), false);
});

test('risk warnings and market signs get their own category', () => {
  assert.equal(categorize(item({ headline: 'ขึ้นเครื่องหมาย C หลักทรัพย์ SET' })), RISK_CATEGORY);
  assert.equal(categorize(item({ headline: 'แจ้งเตือนความเสี่ยงในการลงทุน' })), RISK_CATEGORY);
  assert.equal(categorize(item({ headline: 'ตลาดหลักทรัพย์สั่งเพิกถอนหลักทรัพย์' })), RISK_CATEGORY);
});

test('empty tag and unmatched headline fall into อื่นๆ; a lone DR item is never "DR แบบฟอร์ม"', () => {
  assert.equal(categorize(item({ tag: '', headline: 'ข่าวทั่วไป' })), 'อื่นๆ');
  assert.equal(categorize(item({ product: 'X', headline: DR_HEADLINE })), 'อื่นๆ');
  assert.equal(categorize(item({ tag: '', headline: '' })), 'อื่นๆ');
});

test('the report order covers every category exactly once', () => {
  const unique = new Set(CATEGORY_ORDER);
  assert.equal(unique.size, CATEGORY_ORDER.length);
  for (const c of [DR_CATEGORY, SEC59_CATEGORY, RISK_CATEGORY]) assert.ok(unique.has(c), c);
  assert.equal(CATEGORY_ORDER[CATEGORY_ORDER.length - 1], 'อื่นๆ');
});

test('groupItems merges 7 DR announcements with one template into one group, sampling 3', () => {
  const { groups, singles } = groupItems(drItems(7), { groupMin: 5, groupSample: 3 });
  assert.equal(singles.length, 0);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].items.length, 7);
  assert.equal(groups[0].category, DR_CATEGORY);
  assert.equal(groups[0].template, DR_HEADLINE);
  assert.deepEqual(groups[0].sampleIds, groups[0].items.slice(0, 3).map(newsKey));
});

test('a template with fewer than groupMin items stays as singles', () => {
  const { groups, singles } = groupItems(drItems(4), { groupMin: 5, groupSample: 3 });
  assert.equal(groups.length, 0);
  assert.equal(singles.length, 4);
});

test('only DR rows are grouped by template: same-headline stock rows stay individual', () => {
  const stocks = Array.from({ length: 8 }, (_, i) => item({ id: String(i), symbol: `ST${i}`, tag: 'financial-statement', headline: 'งบการเงิน ไตรมาสที่ 3/2569 (สอบทานแล้ว)' }));
  const { groups, singles } = groupItems(stocks, { groupMin: 5, groupSample: 3 });
  assert.equal(groups.length, 0);
  assert.equal(singles.length, 8);
});

test('different templates form separate groups; the order of first appearance is kept', () => {
  const other = 'แจ้งหลักทรัพย์อ้างอิงประกาศแตกหุ้น (Stock Split)';
  const mixed = [...drItems(5), ...drItems(6, other, 'SP'), item({ id: '9', symbol: 'ABC', headline: 'ข่าวหนึ่ง' })];
  const { groups, singles } = groupItems(mixed, { groupMin: 5, groupSample: 3 });
  assert.deepEqual(groups.map((g) => g.items.length), [5, 6]);
  assert.deepEqual(groups.map((g) => g.template), [DR_HEADLINE, other]);
  assert.deepEqual(singles.map((s) => s.symbol), ['ABC']);
});

test('the same id|symbol row repeated in the input is counted once', () => {
  const rows = drItems(5);
  const { groups } = groupItems([...rows, ...rows], { groupMin: 5, groupSample: 3 });
  assert.equal(groups[0].items.length, 5);
});

test('every input row ends up in exactly one group or in singles', () => {
  const mixed = [...drItems(6), ...drItems(2, 'หัวข้ออื่น', 'OT'), item({ id: '5', symbol: 'Z', headline: 'ข่าว' })];
  const { groups, singles } = groupItems(mixed, { groupMin: 5, groupSample: 3 });
  const out = [...groups.flatMap((g) => g.items), ...singles].map(newsKey).sort();
  assert.deepEqual(out, mixed.map(newsKey).sort());
});

test('every form 59 filing, whatever the wording, becomes ONE group', () => {
  const rows = [...sec59Items(3), item({ id: '9', symbol: 'ABC', headline: 'ข่าวทั่วไป' })];
  const { groups, singles } = groupItems(rows, { groupMin: 5, groupSample: 3 });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].category, SEC59_CATEGORY);
  assert.equal(groups[0].template, SEC59_TEMPLATE);
  assert.equal(groups[0].items.length, 3);
  assert.deepEqual(groups[0].sampleIds, groups[0].items.slice(0, 3).map(newsKey));
  assert.deepEqual(singles.map((s) => s.symbol), ['ABC']);
});

test('a single form 59 filing is left alone (nothing to save by grouping it)', () => {
  const { groups, singles } = groupItems(sec59Items(1), { groupMin: 5, groupSample: 3 });
  assert.equal(groups.length, 0);
  assert.equal(singles.length, 1);
  assert.equal(categorize(singles[0]), SEC59_CATEGORY, 'and it is still shown in the form 59 section');
});

test('SEC59_MIN raises the number of filings needed before they are grouped', () => {
  const { groups, singles } = groupItems(sec59Items(3), { groupMin: 5, groupSample: 3, sec59Min: 5 });
  assert.equal(groups.length, 0);
  assert.equal(singles.length, 3);
});

test('DR groups and the form 59 group coexist without double counting', () => {
  const rows = [...drItems(6), ...sec59Items(3)];
  const { groups, singles } = groupItems(rows, { groupMin: 5, groupSample: 3 });
  assert.equal(singles.length, 0);
  assert.deepEqual(groups.map((g) => g.category), [SEC59_CATEGORY, DR_CATEGORY]);
  const out = groups.flatMap((g) => g.items).map(newsKey).sort();
  assert.deepEqual(out, rows.map(newsKey).sort());
});

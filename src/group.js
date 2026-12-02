// Categorising news rows and merging repeated announcements (spec §6).
import { newsKey, uniqueItems } from './news.js';

export const DR_CATEGORY = 'DR แบบฟอร์ม';
export const SEC59_CATEGORY = 'สรุปแบบ 59';
export const RISK_CATEGORY = 'เตือนความเสี่ยง';
// One group for every SEC form 59 filing in the run: the wording differs per company, the
// substance does not, so a single summary replaces dozens of near-identical lines.
export const SEC59_TEMPLATE = 'สรุปแบบ 59 (รายงานการเปลี่ยนแปลงการถือหลักทรัพย์ของผู้บริหาร)';

/** Report order. LINE card order and colours follow it too. */
export const CATEGORY_ORDER = [
  'งบการเงิน',
  'ปันผล',
  'ประชุมผู้ถือหุ้น',
  'เพิ่มทุน/M&A',
  'ฝ่ายบริหาร',
  'NAV ETF',
  DR_CATEGORY,
  SEC59_CATEGORY,
  RISK_CATEGORY,
  'อื่นๆ',
];

/** Strip dates, ticker-like tokens and numbers so announcements of one template compare equal. */
export function normalizeHeadline(headline) {
  return headline
    .replace(/\d{1,2}\/\d{1,2}\/\d{2,4}/g, ' ')
    .replace(/\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*\b/g, ' ')
    .replace(/\d[\d,.]*/g, ' ')
    .replace(/\(\s*\)/g, ' ') // brackets emptied by the removals above
    .replace(/\s+/g, ' ')
    .trim();
}

const has = (text, ...words) => words.some((w) => text.includes(w));

/** SEC form 59: report of a change in directors'/executives' holdings. */
export const isSec59 = (headline = '') => /แบบ\s*59/.test(headline) || /สรุปแบบ\s*59/.test(headline);

/** Category of one row. Never returns DR แบบฟอร์ม: that category belongs to merged groups only. */
export function categorize(item) {
  const h = item.headline || '';
  if (item.tag === 'nav') return 'NAV ETF';
  if (isSec59(h)) return SEC59_CATEGORY;
  if (item.tag === 'financial-statement' || has(h, 'งบการเงิน')) return 'งบการเงิน';
  if (has(h, 'ปันผล')) return 'ปันผล';
  if (has(h, 'ประชุม') && has(h, 'ผู้ถือหุ้น')) return 'ประชุมผู้ถือหุ้น';
  if (has(h, 'เพิ่มทุน', 'ควบรวม', 'เข้าซื้อ', 'ซื้อกิจการ', 'รับโอนกิจการ')) return 'เพิ่มทุน/M&A';
  if (has(h, 'เครื่องหมาย', 'เตือน', 'ความเสี่ยง', 'เพิกถอน', 'ระงับการซื้อขาย')) return RISK_CATEGORY;
  if (has(h, 'กรรมการ', 'ผู้บริหาร', 'แต่งตั้ง', 'ลาออก')) return 'ฝ่ายบริหาร';
  return 'อื่นๆ';
}

/**
 * Merge announcements that repeat one template into a single summary:
 *  - every SEC form 59 filing becomes one group (>= sec59Min rows), whatever the company;
 *  - DR rows (product "X") are grouped by headline template when there are at least `groupMin`.
 * Stock and ETF filings are company-specific, so they stay individual.
 */
export function groupItems(items, { groupMin, groupSample, sec59Min = 2 }) {
  const rows = uniqueItems(items);
  const sec59 = rows.filter((row) => isSec59(row.headline || ''));
  const rest = rows.filter((row) => !isSec59(row.headline || ''));

  const buckets = new Map();
  for (const row of rest) {
    if (row.product !== 'X') continue;
    const template = normalizeHeadline(row.headline || '');
    if (!template) continue;
    if (!buckets.has(template)) buckets.set(template, []);
    buckets.get(template).push(row);
  }

  const groups = [];
  const grouped = new Set();
  const addGroup = (template, category, members) => {
    members.forEach((m) => grouped.add(newsKey(m)));
    groups.push({ template, category, items: members, sampleIds: members.slice(0, groupSample).map(newsKey) });
  };

  if (sec59.length >= Math.max(2, sec59Min)) addGroup(SEC59_TEMPLATE, SEC59_CATEGORY, sec59);
  for (const [template, members] of buckets) {
    if (members.length < groupMin) continue;
    addGroup(template, DR_CATEGORY, members);
  }
  return { groups, singles: rows.filter((r) => !grouped.has(newsKey(r))) };
}

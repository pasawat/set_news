// Tests for the 2026-12-04 orchestrator changes: full-listing diagnostics, partial-listing
// behaviour (send with a warning), state window preservation, WINDOW_FROM replays, batching.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../src/main.js';
import { newsKey } from '../src/news.js';

const NOW = new Date('2026-11-04T00:30:00Z'); // 07:30 Bangkok; default window starts 2026-11-03T09:30Z
const config = {
  securityTypes: ['S', 'L', 'X'], groupMin: 5, groupSample: 3, sec59Min: 2,
  maxDetailPages: 400, maxSummaryItems: 400, maxInputChars: 6000, retries: 3, retryDelayMs: 0,
  delayMs: 0, lookbackDays: 5, sendWhenEmpty: false, requireCompleteListing: false,
  geminiBatch: 6, geminiRpm: 10, batchItemChars: 1200,
  models: { default: 'gemini-3.5-flash-lite', template: 'gemini-3.5-flash-lite' },
  site: { baseUrl: 'https://www.set.or.th', newsUrl: 'https://www.set.or.th/th/market/news-and-alert/news' },
  reportBaseUrl: 'https://example.test/blob/data',
};
const row = (i) => ({
  id: String(1000 + i), datetime: '2026-11-03T22:00:00+07:00', symbol: `S${i}`, headline: `ข่าวที่ ${i}`,
  tag: '', product: 'S', url: `https://www.set.or.th/th/market/news-and-alert/newsdetails?id=${1000 + i}&symbol=S${i}`,
});

function makeDeps(over = {}) {
  const calls = { windows: [], text: [], flex: [], published: [], batch: [] };
  const rows = over.rows ?? [row(1), row(2)];
  const deps = {
    assertNewsPathsAllowed: async () => {},
    loadStateText: async () => over.stateText ?? '',
    now: () => NOW,
    fetchListing: async (cfg, window) => {
      calls.windows.push(window);
      return {
        items: rows,
        totalCount: over.totalCount ?? rows.length,
        complete: over.complete ?? true,
        method: 'url-query',
        pageSize: over.pageSize === undefined ? 100 : over.pageSize,
        pagesRead: over.pages ?? 1,
        stop: over.stop ?? 'complete',
        rawResponses: [],
      };
    },
    readDetails: async (items) => items.map((it) => ({ id: newsKey(it), ok: true, text: 'เนื้อหาข่าว', attachments: [], attachmentOnly: false })),
    summarizeItem: async (item, detail) => ({ key: newsKey(item), status: detail.ok ? 'ok' : 'unreadable', text: `สรุป ${item.symbol}`, unverified: [], usage: { inputTokens: 1, outputTokens: 1 } }),
    summarizeGroup: async (g, details) => ({ key: g.template, status: 'ok', text: 'สรุปกลุ่ม', unverified: [], usage: { inputTokens: 1, outputTokens: 1 } }),
    summarizeItems: async (entries) => {
      calls.batch.push(entries.map((e) => newsKey(e.item)));
      return {
        results: entries.map((e) => ({ key: newsKey(e.item), status: 'ok', text: `สรุป ${e.item.symbol}`, unverified: [], usage: { inputTokens: 1, outputTokens: 1 } })),
        stats: { calls: 1, batches: 1, fallbacks: 0 },
      };
    },
    pushText: async (messages) => { calls.text.push(messages); },
    pushFlex: async (message) => { calls.flex.push(message); },
    publishToDataBranch: async (args) => { calls.published.push(args); },
    ...over.deps,
  };
  return { deps, calls };
}
const go = (over = {}, argv = [], cfg = {}) => {
  const { deps, calls } = makeDeps(over);
  return run({ config: { ...config, ...cfg }, deps, argv }).then((result) => ({ result, calls }));
};
const published = (calls) => Object.assign({}, ...calls.published.map((p) => p.files));

test('rows are summarized through the batch path: one call carrying every item', async () => {
  const { calls, result } = await go({ rows: [row(1), row(2), row(3)] });
  assert.equal(calls.batch.length, 1);
  assert.deepEqual(calls.batch[0], ['1001|S1', '1002|S2', '1003|S3']);
  assert.equal(result.itemCount, 3);
  assert.match(published(calls)['reports/2026-11-04.md'], /สรุป S2/);
});

test('the report states how the listing was read, so a partial read is visible afterwards', async () => {
  const { calls } = await go({ rows: [row(1)], totalCount: 297, complete: false, pages: 1, stop: 'click-failed', pageSize: null });
  const md = published(calls)['reports/2026-11-04.md'];
  assert.match(md, /อ่านรายการข่าว: 1\/297 แถว/);
  assert.match(md, /หยุดเพราะ click-failed/);
  assert.match(md, /หน้าละ ค่าเริ่มต้น/);
});

test('a partial listing is still sent, with the warning on the card (owner decision)', async () => {
  const { result, calls } = await go({ rows: [row(1)], totalCount: 297, complete: false });
  assert.equal(result.sent, true);
  assert.equal(result.exitCode, 0);
  assert.equal(calls.flex.length, 1);
  assert.match(JSON.stringify(calls.flex[0]), /อ่านรายการข่าวได้ไม่ครบ/);
});

test('a partial listing restarts the next window where this one began, so missed rows are re-read', async () => {
  const { calls } = await go({ rows: [row(1)], totalCount: 297, complete: false, stateText: JSON.stringify({ sentIds: [], lastSuccessAt: null }) });
  const state = JSON.parse(published(calls)['state/state.json']);
  assert.equal(state.lastSuccessAt, '2026-11-03T09:30:00.000Z', 'window start, not "now" and not the old null');
  assert.deepEqual(state.sentIds, ['1001|S1']);
});

test('a complete listing advances the state to now as before', async () => {
  const { calls } = await go({ rows: [row(1)] });
  const state = JSON.parse(published(calls)['state/state.json']);
  assert.equal(state.lastSuccessAt, NOW.toISOString());
});

test('REQUIRE_COMPLETE_LISTING=true turns a partial read into a failed run with an alert', async () => {
  const { result, calls } = await go({ rows: [row(1)], totalCount: 297, complete: false }, [], { requireCompleteListing: true });
  assert.equal(result.exitCode, 1);
  assert.equal(result.sent, false);
  assert.equal(calls.flex.length, 0, 'nothing is sent to LINE');
  assert.match(calls.text[0].join(' '), /อ่านรายการข่าวได้ไม่ครบ/);
  assert.equal('state/state.json' in published(calls), false);
});

test('WINDOW_FROM replays an explicit window (backfill rehearsal) instead of following the state', async () => {
  const { calls } = await go(
    { rows: [row(1)], stateText: JSON.stringify({ sentIds: [], lastSuccessAt: '2026-11-03T20:00:00.000Z' }) },
    ['--dry-run'],
    { windowFrom: '2026-11-03T14:00:00+07:00' },
  );
  assert.equal(calls.windows[0].from.toISOString(), '2026-11-03T07:00:00.000Z');
});

test('WINDOW_FROM cannot reach past the lookback floor', async () => {
  const { calls } = await go({ rows: [row(1)] }, ['--dry-run'], { windowFrom: '2026-01-01T00:00:00+07:00', lookbackDays: 5 });
  assert.equal(calls.windows[0].from.toISOString(), '2026-10-30T00:30:00.000Z');
});

test('an unparsable WINDOW_FROM is ignored, never silently used', async () => {
  const { calls } = await go({ rows: [row(1)] }, ['--dry-run'], { windowFrom: 'พรุ่งนี้เช้า' });
  assert.equal(calls.windows[0].from.toISOString(), '2026-11-03T09:30:00.000Z');
});

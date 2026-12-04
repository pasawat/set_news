import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, DEFAULT_MODEL } from '../src/config.js';

test('defaults match the spec constraints', () => {
  const c = loadConfig({});
  assert.deepEqual(c.securityTypes, ['S', 'L', 'X']);
  assert.equal(c.groupMin, 5);
  assert.equal(c.groupSample, 3);
  assert.equal(c.sec59Min, 2);
  // Raised on 2026-12-04 so one run can read and summarize every row in the window
  // (297 rows on the 3-4 Dec window) instead of stopping at 150 pages / 200 items.
  assert.equal(c.maxDetailPages, 400);
  assert.equal(c.maxSummaryItems, 400);
  assert.equal(c.maxInputChars, 6000);
  assert.equal(c.maxOutputTokens, 8192);
  assert.equal(c.retries, 3);
  assert.equal(c.lookbackDays, 5);
  assert.ok(c.delayMs >= 2500);
  assert.equal(c.sendWhenEmpty, false, 'quiet by default: no message on empty days');
  assert.equal(c.site.baseUrl, 'https://www.set.or.th');
  assert.equal(c.site.newsUrl, 'https://www.set.or.th/th/market/news-and-alert/news');
});

test('both models default to the free-tier Gemini model', () => {
  const c = loadConfig({});
  assert.equal(DEFAULT_MODEL, 'gemini-3.5-flash-lite');
  assert.equal(c.models.default, 'gemini-3.5-flash-lite');
  assert.equal(c.models.template, 'gemini-3.5-flash-lite');
});

test('models can be overridden from env', () => {
  const c = loadConfig({ MODEL_DEFAULT: 'm1', MODEL_TEMPLATE: 'm2' });
  assert.equal(c.models.default, 'm1');
  assert.equal(c.models.template, 'm2');
});

test('env overrides numeric settings', () => {
  assert.equal(loadConfig({ GROUP_MIN: '8' }).groupMin, 8);
  assert.equal(loadConfig({ SEC59_MIN: '3' }).sec59Min, 3);
  assert.equal(loadConfig({ MAX_OUTPUT_TOKENS: '4096' }).maxOutputTokens, 4096);
});

test('non-numeric value in a numeric env var throws', () => {
  assert.throws(() => loadConfig({ GROUP_MIN: 'abc' }), /GROUP_MIN/);
});

test('the Gemini key is read from env and is optional (dry-run without AI)', () => {
  const c = loadConfig({ GEMINI_API_KEY: 'k', LINE_CHANNEL_ACCESS_TOKEN: 't', LINE_USER_ID: 'u' });
  assert.equal(c.geminiKey, 'k');
  assert.equal(c.lineToken, 't');
  assert.equal(c.lineUserId, 'u');
  assert.equal(loadConfig({}).lineToken, undefined);
  assert.equal(loadConfig({}).geminiKey, undefined);
});

test('no Anthropic key is read any more', () => {
  const c = loadConfig({ ANTHROPIC_API_KEY: 'old', GEMINI_API_KEY: 'new' });
  assert.equal(c.geminiKey, 'new');
  assert.equal('anthropicKey' in c, false);
});

test('thinking level defaults to low and can be turned off or changed', () => {
  assert.equal(loadConfig({}).geminiThinking, 'low');
  assert.equal(loadConfig({ GEMINI_THINKING: '' }).geminiThinking, '');
  assert.equal(loadConfig({ GEMINI_THINKING: 'high' }).geminiThinking, 'high');
});

test('SEND_WHEN_EMPTY=false is the default; true turns the empty-day message back on', () => {
  assert.equal(loadConfig({ SEND_WHEN_EMPTY: 'false' }).sendWhenEmpty, false);
  assert.equal(loadConfig({ SEND_WHEN_EMPTY: 'true' }).sendWhenEmpty, true);
});

test('detail reading has a time budget (35 minutes by default) that env can change', () => {
  assert.equal(loadConfig({}).detailBudgetMs, 35 * 60 * 1000);
  assert.equal(loadConfig({ DETAIL_BUDGET_MS: '60000' }).detailBudgetMs, 60000);
});

test('listing pagination defaults: 100 rows per page, at most 40 pages', () => {
  const c = loadConfig({});
  assert.equal(c.listingPageSize, 100);
  assert.equal(c.maxListingPages, 40);
  assert.equal(c.listingRetries, 3, 'three page-size attempts before a partial read is accepted');
  assert.equal(loadConfig({ LISTING_PAGE_SIZE: '50' }).listingPageSize, 50);
  assert.equal(loadConfig({ MAX_LISTING_PAGES: '3' }).maxListingPages, 3);
});

test('batch summaries default to 6 items per request at 10 requests per minute', () => {
  const c = loadConfig({});
  assert.equal(c.geminiBatch, 6);
  assert.equal(c.geminiRpm, 10);
  assert.equal(c.batchItemChars, 1200);
  assert.equal(loadConfig({ GEMINI_BATCH: '1' }).geminiBatch, 1);
  assert.equal(loadConfig({ GEMINI_RPM: '15' }).geminiRpm, 15);
});

test('a batch of zero or a non-positive rpm is refused', () => {
  assert.throws(() => loadConfig({ GEMINI_BATCH: '0' }), /GEMINI_BATCH/);
  assert.throws(() => loadConfig({ GEMINI_RPM: '0' }), /GEMINI_RPM/);
  assert.throws(() => loadConfig({ LISTING_PAGE_SIZE: '0' }), /LISTING_PAGE_SIZE/);
});

test('a partial listing is still sent by default; REQUIRE_COMPLETE_LISTING=true stops the run', () => {
  assert.equal(loadConfig({}).requireCompleteListing, false, 'owner decision 2026-12-04: send partial + warning');
  assert.equal(loadConfig({ REQUIRE_COMPLETE_LISTING: 'true' }).requireCompleteListing, true);
  assert.equal(loadConfig({ REQUIRE_COMPLETE_LISTING: 'false' }).requireCompleteListing, false);
});

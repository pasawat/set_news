// Tests for the 2026-12-04 pagination fix: page-size selection, stop reasons, diagnostics.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attemptSizes, describeListing, pickPageSize } from '../src/listing.js';

test('the widest offered rows-per-page is chosen, capped by the setting', () => {
  assert.equal(pickPageSize([10, 20, 30, 50, 100], 100), 100);
  assert.equal(pickPageSize([10, 20, 30, 50, 100], 30), 30);
  assert.equal(pickPageSize([10, 20], 100), 20, 'never invent an option the page does not offer');
  assert.equal(pickPageSize([], 100), null);
  assert.equal(pickPageSize(['10', '50'], 100), 50, 'labels come in as strings');
});

test('page sizes that are not positive numbers are ignored', () => {
  assert.equal(pickPageSize([0, -5, Number.NaN, 20], 100), 20);
});

test('a retry plan changes the page size, because the same size would repeat the same gap', () => {
  assert.deepEqual(attemptSizes(100), [100, 50, 20]);
  assert.deepEqual(attemptSizes(100, 1), [100]);
  assert.deepEqual(attemptSizes(30), [30, 20]);
  assert.deepEqual(attemptSizes(20), [20], 'no point retrying the size the page already uses');
});

test('the run log states how many rows were read, out of how many, and why it stopped', () => {
  const line = describeListing({ items: new Array(297), totalCount: 297, pagesRead: 3, pageSize: 100, stop: 'complete' });
  assert.equal(line, 'rows=297/297 pageSize=100 pages=3 stop=complete');
});

test('a partial read names the stop reason instead of looking complete', () => {
  const line = describeListing({ items: new Array(20), totalCount: 297, pagesRead: 1, pageSize: null, stop: 'click-failed', stopDetail: 'no-control' });
  assert.match(line, /rows=20\/297/);
  assert.match(line, /pageSize=default/);
  assert.match(line, /stop=click-failed/);
  assert.match(line, /sizing=no-control/);
});

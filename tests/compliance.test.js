// Enforces spec §3: the code must not impersonate browsers/bots, call SET's API directly,
// or fetch attachments from the attachment host. Outbound HTTPS is allowed only where listed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = new URL('../src/', import.meta.url).pathname;

function sourceFiles(dir = SRC) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sourceFiles(join(dir, e.name)) : e.name.endsWith('.js') ? [join(dir, e.name)] : [],
  );
}

const FORBIDDEN = [
  'setExtraHTTPHeaders',
  'userAgent:',
  'user-agent',
  '.request.get',
  '.request.post',
  'page.request',
  "waitForEvent('download'",
  'waitForEvent("download"',
  'acceptDownloads',
  'extraHTTPHeaders',
  'addCookies',
  'storageState',
  '.route(',
  '.evaluate(',
  'fetch(',
];

const EXEMPT = {
  // robots.js legitimately names the robots.txt field "User-agent" (it parses it; it never sets one).
  'robots.js': ['user-agent'],
  // gemini.js is the one module allowed to make its own HTTPS request (to Google, never to SET).
  'gemini.js': ['fetch('],
};

test('src/ contains none of the forbidden access patterns', () => {
  const files = sourceFiles();
  assert.ok(files.length > 0, 'expected source files');
  for (const file of files) {
    const text = readFileSync(file, 'utf8').toLowerCase();
    const exempt = EXEMPT[file.split('/').pop()] || [];
    for (const pattern of FORBIDDEN) {
      if (exempt.includes(pattern.toLowerCase())) continue;
      assert.equal(text.includes(pattern.toLowerCase()), false, `${file} contains forbidden "${pattern}"`);
    }
  }
});

test('only guards.js may mention the attachment host (to reject it)', () => {
  for (const file of sourceFiles()) {
    if (file.endsWith('/guards.js')) continue;
    assert.equal(readFileSync(file, 'utf8').includes('weblink.set.or.th'), false, `${file} mentions the attachment host`);
  }
});

test('no source file calls SET except through the browser:', () => {
  for (const file of sourceFiles()) {
    if (file.endsWith('/config.js') || file.endsWith('/robots.js') || file.endsWith('/guards.js')) continue;
    assert.equal(readFileSync(file, 'utf8').includes('www.set.or.th'), false, `${file} hard-codes a SET url`);
  }
});

test('the Gemini client talks to Google only, never to SET', () => {
  const text = readFileSync(join(SRC, 'gemini.js'), 'utf8');
  assert.match(text, /generativelanguage\.googleapis\.com/);
  assert.equal(/set\.or\.th/.test(text), false, 'gemini.js must not mention SET');
  assert.match(text, /x-goog-api-key/);
  assert.equal(/key=/.test(text), false, 'the key travels in a header, never in a query string');
});

test('detail.js opens a page only after isSetNewsUrl allowed it', () => {
  const text = readFileSync(join(SRC, 'detail.js'), 'utf8');
  assert.match(text, /import \{ isSetNewsUrl \} from '\.\/guards\.js'/);
  const guard = text.indexOf('isSetNewsUrl(item.url)');
  const open = text.indexOf('page.goto(');
  assert.ok(guard > 0 && open > guard, 'the url guard must come before page.goto');
});

test('no Claude/Anthropic dependency is left in the code', () => {
  const offenders = sourceFiles().filter((f) => /anthropic|claude/i.test(readFileSync(f, 'utf8')));
  assert.deepEqual(offenders, []);
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(Object.keys(pkg.dependencies).some((d) => /anthropic|claude/i.test(d)), false);
});

test('no old corporate theme colour survives anywhere in src/', () => {
  const old = ['#306FC7', '#F6C24A', '#43938F', '#DA3832', 'CP AXTRA'];
  for (const file of sourceFiles()) {
    const text = readFileSync(file, 'utf8');
    for (const colour of old) assert.equal(text.toUpperCase().includes(colour.toUpperCase()), false, `${file} contains ${colour}`);
  }
});

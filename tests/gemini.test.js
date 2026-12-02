import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGeminiClient } from '../src/gemini.js';

const ok = (json) => async () => ({ ok: true, status: 200, text: async () => JSON.stringify(json) });
const err = (status, body) => async () => ({ ok: false, status, text: async () => JSON.stringify(body) });
const params = (o = {}) => ({ model: 'gemini-3.5-flash-lite', system: 'กฎ', user: '<news_text>x</news_text>', maxOutputTokens: 8192, thinking: 'low', ...o });

function capture(handler) {
  const calls = [];
  const fn = async (url, init) => { calls.push({ url, init }); return handler(url, init); };
  fn.calls = calls;
  return fn;
}

test('a request carries the model, the system instruction and the news text as a user turn', async () => {
  const f = capture(ok({ candidates: [{ content: { parts: [{ text: 'สรุป' }] }, finishReason: 'STOP' }] }));
  await createGeminiClient({ apiKey: 'KEY', fetchImpl: f }).generate(params());
  const { url, init } = f.calls[0];
  assert.match(url, /\/models\/gemini-3\.5-flash-lite:generateContent$/);
  assert.match(url, /generativelanguage\.googleapis\.com/);
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['x-goog-api-key'], 'KEY');
  assert.equal(init.headers.Authorization, undefined, 'no bearer header: Gemini uses the API-key header');
  assert.equal(url.includes('KEY'), false, 'the key never appears in the URL');
  const body = JSON.parse(init.body);
  assert.equal(body.systemInstruction.parts[0].text, 'กฎ');
  assert.equal(body.contents[0].role, 'user');
  assert.equal(body.contents[0].parts[0].text, '<news_text>x</news_text>');
  assert.equal(body.generationConfig.maxOutputTokens, 8192);
  assert.deepEqual(body.generationConfig.thinkingConfig, { thinkingLevel: 'low' });
});

test('text, finish reason and token usage are normalised', async () => {
  const f = capture(ok({
    candidates: [{ content: { parts: [{ text: 'สรุปข่าว' }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30, thoughtsTokenCount: 70 },
  }));
  const r = await createGeminiClient({ apiKey: 'KEY', fetchImpl: f }).generate(params());
  assert.equal(r.text, 'สรุปข่าว');
  assert.equal(r.finishReason, 'STOP');
  // thinking tokens are billed as output, so they are counted there
  assert.deepEqual(r.usage, { inputTokens: 120, outputTokens: 100 });
});

test('thought parts are not part of the summary', async () => {
  const f = capture(ok({ candidates: [{ content: { parts: [{ text: 'คิดในใจ', thought: true }, { text: 'คำตอบ' }] }, finishReason: 'STOP' }] }));
  const r = await createGeminiClient({ apiKey: 'KEY', fetchImpl: f }).generate(params());
  assert.equal(r.text, 'คำตอบ');
});

test('an empty candidate list is reported, not crashed on', async () => {
  const f = capture(ok({ promptFeedback: { blockReason: 'SAFETY' } }));
  const r = await createGeminiClient({ apiKey: 'KEY', fetchImpl: f }).generate(params());
  assert.equal(r.text, '');
  assert.equal(r.finishReason, 'SAFETY');
});

test('an HTTP error carries the status for retry decisions and never the key', async () => {
  const f = capture(err(429, { error: { message: 'rate limited for KEY' } }));
  await assert.rejects(
    () => createGeminiClient({ apiKey: 'KEY', fetchImpl: f }).generate(params()),
    (e) => e.status === 429 && /429/.test(e.message) && !e.message.includes('KEY'),
  );
});

test('a model that rejects thinkingConfig is retried without it, and the client remembers', async () => {
  let n = 0;
  const f = async (url, init) => {
    n++;
    const body = JSON.parse(init.body);
    if (body.generationConfig.thinkingConfig) {
      return { ok: false, status: 400, text: async () => JSON.stringify({ error: { message: 'Unknown field: generationConfig.thinkingConfig' } }) };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text: 'สรุป' }] }, finishReason: 'STOP' }] }) };
  };
  const client = createGeminiClient({ apiKey: 'KEY', fetchImpl: f });
  assert.equal((await client.generate(params())).text, 'สรุป');
  assert.equal((await client.generate(params())).text, 'สรุป');
  assert.equal(n, 3, 'one rejected attempt, then two accepted ones');
});

test('a plain 400 is not retried inside the client', async () => {
  const f = capture(err(400, { error: { message: 'API key not valid' } }));
  await assert.rejects(() => createGeminiClient({ apiKey: 'KEY', fetchImpl: f }).generate(params()), (e) => e.status === 400);
  assert.equal(f.calls.length, 1);
});

test('an empty key is refused up front', () => {
  assert.throws(() => createGeminiClient({ apiKey: '' }), /GEMINI_API_KEY/);
});

test('thinking can be switched off for a cheaper run', async () => {
  const f = capture(ok({ candidates: [{ content: { parts: [{ text: 'สรุป' }] } }] }));
  await createGeminiClient({ apiKey: 'KEY', fetchImpl: f }).generate(params({ thinking: '' }));
  const body = JSON.parse(f.calls[0].init.body);
  assert.equal(body.generationConfig.thinkingConfig, undefined);
});

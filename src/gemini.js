// Gemini API client (REST, no SDK). The only outbound call in this project besides
// robots.txt and the LINE push API; it only ever talks to Google's API endpoint.
//
// One `generate()` call = one HTTP request. Retries live in summarize.js so that
// attempts, backoff and the "no summaries without confirmation" rules stay in one place.

export const GEMINI_DEFAULT_BASE = 'https://generativelanguage.googleapis.com/v1beta';

const clean = (text, apiKey) => (apiKey ? String(text).split(apiKey).join('***') : String(text));

const looksLikeThinkingRejection = (status, body) =>
  status === 400 && /thinking/i.test(body) && /(invalid|unknown|unsupported|not supported|cannot find field)/i.test(body);

/** Text of a candidate, ignoring thought parts. */
function candidateText(json) {
  const parts = json?.candidates?.[0]?.content?.parts || [];
  return parts
    .filter((p) => p && typeof p.text === 'string' && p.thought !== true)
    .map((p) => p.text)
    .join('')
    .trim();
}

function usageOf(json) {
  const u = json?.usageMetadata || {};
  return {
    inputTokens: u.promptTokenCount ?? 0,
    // Thinking tokens are billed as output, so they belong in the same number.
    outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0),
  };
}

/**
 * Create a client with `.generate({ model, system, user, maxOutputTokens, thinking })`.
 * Resolves to `{ text, finishReason, usage }`; throws an Error carrying `.status` on HTTP failure.
 */
export function createGeminiClient({ apiKey, fetchImpl = fetch, baseUrl = GEMINI_DEFAULT_BASE } = {}) {
  if (!apiKey) throw new Error('GEMINI_API_KEY is required');
  // Flipped to false for the rest of the run if the model rejects thinkingConfig.
  let sendThinking = true;

  async function request({ model, system, user, maxOutputTokens, thinking }, useThinking) {
    const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: {
        maxOutputTokens,
        ...(useThinking && thinking ? { thinkingConfig: { thinkingLevel: thinking } } : {}),
      },
    };
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
    });
    const raw = await res.text();
    if (!res.ok) {
      let message = raw;
      try {
        const json = JSON.parse(raw);
        message = json?.error?.message || raw;
      } catch {
        // non-JSON error body: keep the text
      }
      const error = new Error(`Gemini API HTTP ${res.status}: ${clean(message, apiKey).slice(0, 300)}`);
      error.status = res.status;
      error.body = clean(raw, apiKey);
      throw error;
    }
    let json;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new Error('Gemini API returned a non-JSON body');
    }
    const blocked = json?.promptFeedback?.blockReason;
    return {
      text: candidateText(json),
      finishReason: blocked ? String(blocked) : json?.candidates?.[0]?.finishReason || 'STOP',
      usage: usageOf(json),
    };
  }

  return {
    async generate(params) {
      try {
        return await request(params, sendThinking);
      } catch (e) {
        // Some model versions do not accept thinkingConfig: retry once without it, then remember.
        if (!sendThinking || !looksLikeThinkingRejection(e.status, e.body || '')) throw e;
        sendThinking = false;
        return request(params, false);
      }
    },
  };
}

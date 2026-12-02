// Stand-in for the Gemini client used by --no-ai / key-less dry runs: returns an excerpt of the
// news text instead of a summary, so the rest of the pipeline can be exercised without an API key.
const EXCERPT_LINES = 3;

/** Same shape as createGeminiClient().generate(), zero cost and zero network. */
export function createNoAiClient() {
  return {
    async generate({ user }) {
      const match = /<news_text>\n([\s\S]*)\n<\/news_text>/.exec(user);
      const excerpt = (match ? match[1] : '').split('\n').filter(Boolean).slice(0, EXCERPT_LINES).join('\n');
      return {
        text: `${excerpt}\n(ตัดตอนจากต้นฉบับ ไม่ได้สรุปด้วย AI)`,
        finishReason: 'STOP',
        usage: { inputTokens: 0, outputTokens: 0 },
      };
    },
  };
}

export const noAiClient = createNoAiClient();

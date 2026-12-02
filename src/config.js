// Runtime configuration. Defaults come from the spec; env vars override.

const NUMERIC = {
  groupMin: ['GROUP_MIN', 5],
  groupSample: ['GROUP_SAMPLE', 3],
  sec59Min: ['SEC59_MIN', 2],
  maxDetailPages: ['MAX_DETAIL_PAGES', 150],
  maxSummaryItems: ['MAX_SUMMARY_ITEMS', 200],
  maxInputChars: ['MAX_INPUT_CHARS', 6000],
  maxOutputTokens: ['MAX_OUTPUT_TOKENS', 8192],
  retries: ['RETRIES', 3],
  delayMs: ['DELAY_MS', 2500],
  lookbackDays: ['LOOKBACK_DAYS', 5],
  detailBudgetMs: ['DETAIL_BUDGET_MS', 20 * 60 * 1000],
};

// Free-tier Gemini model: no paid AI subscription is needed. Override with MODEL_DEFAULT / MODEL_TEMPLATE.
export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

function num(env, name, fallback) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number, got "${raw}"`);
  return n;
}

export function loadConfig(env = process.env) {
  const config = { securityTypes: ['S', 'L', 'X'] };
  for (const [key, [name, fallback]] of Object.entries(NUMERIC)) {
    config[key] = num(env, name, fallback);
  }
  if (config.delayMs < 2500) throw new Error('DELAY_MS must be >= 2500 (spec §3.3)');
  // Quiet by default: a day with no new news sends nothing at all.
  config.sendWhenEmpty = env.SEND_WHEN_EMPTY === undefined ? false : env.SEND_WHEN_EMPTY !== 'false';
  config.models = {
    default: env.MODEL_DEFAULT || DEFAULT_MODEL,
    template: env.MODEL_TEMPLATE || DEFAULT_MODEL,
  };
  config.site = {
    baseUrl: 'https://www.set.or.th',
    newsUrl: 'https://www.set.or.th/th/market/news-and-alert/news',
  };
  config.geminiKey = env.GEMINI_API_KEY;
  config.geminiApiBase = env.GEMINI_API_BASE || GEMINI_API_BASE;
  // Thinking level for Gemini ("low", "high", ...). Empty string omits the field entirely.
  config.geminiThinking = env.GEMINI_THINKING === undefined ? 'low' : env.GEMINI_THINKING;
  config.lineToken = env.LINE_CHANNEL_ACCESS_TOKEN;
  config.lineUserId = env.LINE_USER_ID;
  return config;
}

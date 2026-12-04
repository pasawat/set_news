// Runtime configuration. Defaults come from the spec; env vars override.

const NUMERIC = {
  groupMin: ['GROUP_MIN', 5],
  groupSample: ['GROUP_SAMPLE', 3],
  sec59Min: ['SEC59_MIN', 2],
  // Every row in the window is read and summarized, so the ceilings are wide enough for a
  // full weeknight-plus-overnight batch (297 rows on 2026-12-04) and still bounded.
  maxDetailPages: ['MAX_DETAIL_PAGES', 400],
  maxSummaryItems: ['MAX_SUMMARY_ITEMS', 400],
  maxInputChars: ['MAX_INPUT_CHARS', 6000],
  maxOutputTokens: ['MAX_OUTPUT_TOKENS', 8192],
  retries: ['RETRIES', 3],
  delayMs: ['DELAY_MS', 2500],
  lookbackDays: ['LOOKBACK_DAYS', 5],
  detailBudgetMs: ['DETAIL_BUDGET_MS', 35 * 60 * 1000],
  // Listing pagination: rows per page picked in the page's own dropdown, and a hard page cap.
  listingPageSize: ['LISTING_PAGE_SIZE', 100],
  maxListingPages: ['MAX_LISTING_PAGES', 40],
  // How many page-size attempts a listing read gets before the run accepts a partial read.
  listingRetries: ['LISTING_RETRIES', 3],
  // Gemini batching: items per request, and the client-side requests-per-minute pace.
  geminiBatch: ['GEMINI_BATCH', 6],
  geminiRpm: ['GEMINI_RPM', 10],
  batchItemChars: ['BATCH_ITEM_CHARS', 1200],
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
  if (config.geminiBatch < 1) throw new Error('GEMINI_BATCH must be >= 1');
  if (config.geminiRpm <= 0) throw new Error('GEMINI_RPM must be > 0');
  if (config.listingPageSize < 1) throw new Error('LISTING_PAGE_SIZE must be >= 1');
  // Quiet by default: a day with no new news sends nothing at all.
  config.sendWhenEmpty = env.SEND_WHEN_EMPTY === undefined ? false : env.SEND_WHEN_EMPTY !== 'false';
  // A partial listing is still sent, with a warning on the card (owner decision 2026-12-04).
  // Set REQUIRE_COMPLETE_LISTING=true to fail the run instead.
  config.requireCompleteListing = env.REQUIRE_COMPLETE_LISTING === 'true';
  config.models = {
    default: env.MODEL_DEFAULT || DEFAULT_MODEL,
    template: env.MODEL_TEMPLATE || DEFAULT_MODEL,
  };
  config.site = {
    baseUrl: 'https://www.set.or.th',
    newsUrl: 'https://www.set.or.th/th/market/news-and-alert/news',
  };
  // Optional explicit window start (ISO 8601). Used by the dry-run rehearsal to replay a
  // specific evening-to-morning window; a real digest leaves it unset and follows the state.
  config.windowFrom = env.WINDOW_FROM || null;
  config.geminiKey = env.GEMINI_API_KEY;
  config.geminiApiBase = env.GEMINI_API_BASE || GEMINI_API_BASE;
  // Thinking level for Gemini ("low", "high", ...). Empty string omits the field entirely.
  config.geminiThinking = env.GEMINI_THINKING === undefined ? 'low' : env.GEMINI_THINKING;
  config.lineToken = env.LINE_CHANNEL_ACCESS_TOKEN;
  config.lineUserId = env.LINE_USER_ID;
  return config;
}

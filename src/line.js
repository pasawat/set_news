// LINE Messaging API: build the Flex carousel digest and push it (spec §8).
import { randomUUID } from 'node:crypto';
import { backoffDelay, sleep } from './retry.js';

const PUSH_URL = 'https://api.line.me/v2/bot/message/push';
const MAX_PER_PUSH = 5;

/** Modern financial palette: one accent per news class, never the old corporate theme. */
export const PALETTE = {
  navy: '#1B365D', // overview of SET news and ordinary stocks
  teal: '#006D77', // DR and foreign ETF
  green: '#2E7D32', // rights, XD dividends, positive announcements
  red: '#C62828', // risk warnings, market signs, SEC form 59
  ink: '#1F2933',
  muted: '#5A6672',
  border: '#D9E1E8',
  surface: '#F5F7FA',
  white: '#FFFFFF',
};

export const FLEX = { maxBubbles: 5, maxBubbleChars: 4200, maxAltText: 400 };

// Hard-split text into chunks of at most `max` UTF-16 units without splitting a surrogate pair.
function chunk(text, max) {
  const out = [];
  for (let i = 0; i < text.length; ) {
    let end = Math.min(i + max, text.length);
    if (end < text.length) {
      const c = text.charCodeAt(end - 1);
      if (c >= 0xd800 && c <= 0xdbff) end--; // do not end on a high surrogate
    }
    out.push(text.slice(i, end));
    i = end;
  }
  return out;
}

function toPieces(blocks, max) {
  const pieces = [];
  let firstBlock = true;
  for (const block of blocks) {
    if (!block.trim()) continue;
    let firstLine = true;
    for (const line of block.split('\n')) {
      const sep = pieces.length === 0 ? '' : firstLine && !firstBlock ? '\n\n' : '\n';
      const parts = chunk(line, max);
      parts.forEach((text, i) => pieces.push({ text, sep: i === 0 ? sep : '' }));
      firstLine = false;
    }
    firstBlock = false;
  }
  return pieces;
}

/** Pack blocks into messages of at most `maxChars`; beyond `maxMessages` cut the end and append `tailNote`. */
export function splitMessages(blocks, { maxChars = 5000, maxMessages = 5 } = {}, tailNote = '') {
  const messages = [];
  let current = '';
  for (const piece of toPieces(blocks, maxChars)) {
    const addition = (current ? piece.sep : '') + piece.text;
    if (current && current.length + addition.length > maxChars) {
      messages.push(current);
      current = piece.text;
    } else {
      current += addition;
    }
  }
  if (current) messages.push(current);
  if (messages.length <= maxMessages) return messages;

  const kept = messages.slice(0, maxMessages);
  const room = maxChars - tailNote.length - 1;
  let last = kept[maxMessages - 1];
  while (last.length > room && last.includes('\n')) last = last.slice(0, last.lastIndexOf('\n'));
  if (last.length > room) last = chunk(last, Math.max(room, 1))[0];
  kept[maxMessages - 1] = `${last}\n${tailNote}`;
  return kept;
}

// ---------------------------------------------------------------- Flex carousel

const text = (value, extra = {}) => ({ type: 'text', text: String(value), wrap: true, ...extra });

/** Sum of every text string inside a bubble: the per-bubble budget is measured on this. */
export function bubbleChars(node) {
  if (!node || typeof node !== 'object') return 0;
  if (Array.isArray(node)) return node.reduce((sum, child) => sum + bubbleChars(child), 0);
  const own = typeof node.text === 'string' ? node.text.length : 0;
  return Object.entries(node).reduce((sum, [key, value]) => (key === 'text' ? sum : sum + bubbleChars(value)), own);
}

function trimBody(bubble) {
  const body = bubble.body?.contents;
  if (!Array.isArray(body)) return bubble;
  while (bubbleChars(bubble) > FLEX.maxBubbleChars && body.length > 1) body.pop();
  if (bubbleChars(bubble) > FLEX.maxBubbleChars && body.length === 1) {
    body[0].text = chunk(body[0].text, Math.max(1, body[0].text.length - (bubbleChars(bubble) - FLEX.maxBubbleChars)))[0];
  }
  return bubble;
}

/** One card = one bubble: coloured header, body lines, optional link button in the footer. */
export function buildBubble(card) {
  const color = card.color || PALETTE.navy;
  const bubble = {
    type: 'bubble',
    size: 'mega',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: color,
      paddingAll: '16px',
      spacing: 'xs',
      contents: [
        text(card.title, { color: PALETTE.white, weight: 'bold', size: 'md' }),
        ...(card.subtitle ? [text(card.subtitle, { color: '#E6EDF5', size: 'xs' })] : []),
      ],
    },
    body: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: PALETTE.surface,
      paddingAll: '16px',
      spacing: 'sm',
      contents: (card.lines || []).filter((l) => String(l).trim()).length
        ? (card.lines || []).filter((l) => String(l).trim()).map((line) => text(line, { color: PALETTE.ink, size: 'sm' }))
        : [text('—', { color: PALETTE.muted, size: 'sm' })],
    },
  };
  if (card.button && card.button.uri) {
    bubble.footer = {
      type: 'box',
      layout: 'vertical',
      backgroundColor: PALETTE.surface,
      paddingAll: '12px',
      contents: [
        {
          type: 'button',
          style: 'primary',
          color,
          height: 'sm',
          action: { type: 'uri', label: String(card.button.label || 'เปิดรายงานเต็ม'), uri: card.button.uri },
        },
      ],
    };
  }
  return trimBody(bubble);
}

/**
 * Build the digest as a Flex carousel: at most 5 bubbles, each bubble at most 4,200 characters.
 * The last card carries the button to the full report on the `data` branch.
 */
export function buildCarousel(cards, { altText } = {}) {
  const list = (cards || []).filter(Boolean);
  if (list.length === 0) throw new Error('buildCarousel needs at least one card');
  if (list.length > FLEX.maxBubbles) throw new Error(`Flex carousel allows at most ${FLEX.maxBubbles} bubbles (got ${list.length})`);
  const alt = String(altText || list.map((c) => c.title).join(' | ')).slice(0, FLEX.maxAltText);
  return {
    type: 'flex',
    altText: alt || 'สรุปข่าว SET',
    contents: { type: 'carousel', contents: list.map(buildBubble) },
  };
}

// ---------------------------------------------------------------- push

/**
 * Push messages to one LINE user. Retries 429/5xx/network errors with one idempotency key.
 * `messages` are complete message objects (text or flex).
 */
export async function pushMessages({ token, userId, messages, fetchImpl = fetch, retryDelayMs = 1000, retries = 3 }) {
  if (messages.length > MAX_PER_PUSH) throw new Error(`LINE allows at most ${MAX_PER_PUSH} messages per push (got ${messages.length})`);
  const clean = (s) => String(s).split(token).join('***');
  const body = JSON.stringify({ to: userId, messages });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Line-Retry-Key': randomUUID() };
  let last;
  for (let attempt = 1; attempt <= retries; attempt++) {
    let res;
    try {
      res = await fetchImpl(PUSH_URL, { method: 'POST', headers, body });
    } catch (e) {
      last = new Error(`LINE push failed: ${clean(e.message)}`);
      if (attempt < retries) await sleep(backoffDelay(attempt, retryDelayMs, e));
      continue;
    }
    if (res.ok) return;
    const detail = clean(await res.text()).slice(0, 300);
    const error = new Error(`LINE push failed: HTTP ${res.status} ${detail}`);
    if (res.status !== 429 && res.status < 500) throw error;
    last = error;
    if (attempt < retries) await sleep(backoffDelay(attempt, retryDelayMs, { headers: res.headers }));
  }
  throw last;
}

/** Push plain text messages (alerts, empty-day notice). */
export async function pushLine({ messages, ...rest }) {
  return pushMessages({ ...rest, messages: messages.map((value) => ({ type: 'text', text: String(value) })) });
}

/** Push one Flex carousel. */
export async function pushFlex({ message, ...rest }) {
  return pushMessages({ ...rest, messages: [message] });
}

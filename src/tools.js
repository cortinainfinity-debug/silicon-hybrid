/** Prompt builders + local-only helpers (no network). */

export const SAMPLE_PROMPT =
  '[SAMPLE DATA] Meeting notes (fictional): Alex will send the Q3 budget by Friday. ' +
  'Jordan mentioned a vendor quote around $12,400. No real customers. Summarise decisions and owners.';

export const TOOLS = {
  summarize: {
    label: 'Summarise',
    wrap: (t) => `Summarise the following in ≤5 short bullets. Keep names. Text:\n\n${t}`,
  },
  rewrite: {
    label: 'Rewrite plain',
    wrap: (t) => `Rewrite in clear plain English, keep meaning, no fluff:\n\n${t}`,
  },
  actions: {
    label: 'Extract actions',
    wrap: (t) => `Extract action items as a checklist (owner + task + deadline if present):\n\n${t}`,
  },
  privacy: {
    label: 'Privacy review',
    wrap: (t) =>
      `Privacy review for sharing externally. List: (1) sensitive fields to remove, (2) safer rewrite. Do not invent facts.\n\n${t}`,
  },
};

/** Local regex scan — not ML, not a guarantee. */
export function scanPii(text) {
  const hits = [];
  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
  const phone = text.match(/\+?\d[\d\s().-]{8,}\d/g) || [];
  const cardish = text.match(/\b(?:\d[ -]*?){13,19}\b/g) || [];
  if (email.length) hits.push(`${email.length} email-like`);
  if (phone.length) hits.push(`${phone.length} phone-like`);
  if (cardish.length) hits.push(`${cardish.length} long number-like`);
  return hits;
}

const HISTORY_KEY = 'silicon_hybrid_latency_v1';

export function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
  } catch {
    return [];
  }
}

export function pushHistory(entry) {
  const list = loadHistory();
  list.unshift(entry);
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 12))); } catch {}
  return list.slice(0, 12);
}

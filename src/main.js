import { askStream, askVerified, InferenceMode } from './ai.js';
import { SAMPLE_PROMPT, TOOLS, scanPii, loadHistory, pushHistory } from './tools.js';
import { renderMarkdown } from './markdown.js';

const $ = (id) => document.getElementById(id);
const MODES = {
  PREFER_ON_DEVICE: 'Auto',
  ONLY_ON_DEVICE: 'Private',
  PREFER_IN_CLOUD: 'Power',
  ONLY_IN_CLOUD: 'Cloud',
  VERIFIED: 'Verified',
};
const SOURCE_LABEL = { on_device: 'On-device · Gemini Nano', in_cloud: 'Cloud · Firebase AI Logic' };

let mode = 'PREFER_ON_DEVICE';
let activeTool = null;
let busy = false;
let lastPrompt = null; // { text, tool }

/* ───────── On-device availability (real Chrome Prompt API check) ───────── */
async function checkNano() {
  let state = 'unavailable';
  try {
    if ('LanguageModel' in self) state = await self.LanguageModel.availability();
  } catch { state = 'unavailable'; }
  const label = {
    available: 'Ready',
    downloadable: 'Downloads on first use',
    downloading: 'Downloading…',
    unavailable: 'Not on this device',
  }[state] || state;
  $('nanoStat').textContent = label;
  $('fine').textContent = state === 'available' || state === 'downloadable' || state === 'downloading'
    ? 'Gemini Nano is ready in this browser. Silicon can make mistakes — check important info.'
    : 'On-device AI isn’t available here — Auto will use the cloud. Silicon can make mistakes.';
}
checkNano();

/* ───────── Mode switcher ───────── */
function setMode(next) {
  mode = next;
  $('modeLabel').textContent = MODES[mode];
  $('modeStat').textContent = MODES[mode];
  document.querySelectorAll('#modeMenu [data-mode]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
}
function toggleMenu(open) {
  const sw = $('switcher');
  const isOpen = open ?? !sw.classList.contains('open');
  sw.classList.toggle('open', isOpen);
  $('modeBtn').setAttribute('aria-expanded', String(isOpen));
}
$('modeBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleMenu(); });
$('modeMenu').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mode]');
  if (!b) return;
  setMode(b.dataset.mode);
  toggleMenu(false);
});
document.addEventListener('click', (e) => { if (!e.target.closest('#switcher')) toggleMenu(false); });
setMode(mode);

/* ───────── Drawer (phone) ───────── */
function drawer(open) {
  $('info').classList.toggle('open', open);
  $('scrim').hidden = !open;
}
$('menuBtn').addEventListener('click', () => drawer(true));
$('scrim').addEventListener('click', () => drawer(false));

/* ───────── Composer ───────── */
const q = $('q');
function autosize() {
  q.style.height = 'auto';
  q.style.height = Math.min(q.scrollHeight, 160) + 'px';
}
function syncSend() { $('sendBtn').disabled = busy || !q.value.trim(); }
function refreshPii() {
  const hits = scanPii(q.value);
  const show = hits.length > 0 && mode !== 'ONLY_ON_DEVICE';
  $('piiBox').hidden = !show;
  if (show) $('piiList').textContent = hits.join(', ');
}
q.addEventListener('input', () => { autosize(); syncSend(); refreshPii(); });
q.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $('composer').requestSubmit();
  }
});
$('piiPrivate').addEventListener('click', () => { setMode('ONLY_ON_DEVICE'); refreshPii(); });

function setTool(tool) {
  activeTool = tool;
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === tool));
  q.placeholder = tool ? `Paste the text to ${TOOLS[tool].label.toLowerCase()}…` : 'Message Silicon…';
  $('toolTag').hidden = !tool;
  if (tool) $('toolName').textContent = TOOLS[tool].label;
  q.focus();
}
function bindTools(root) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tool]');
    if (!b) return;
    setTool(activeTool === b.dataset.tool ? null : b.dataset.tool);
  });
}
bindTools($('suggestions'));
$('toolClear').addEventListener('click', () => setTool(null));
bindTools($('toolsRow'));
$('toolsBtn').addEventListener('click', () => {
  const row = $('toolsRow');
  row.hidden = !row.hidden;
  $('toolsBtn').setAttribute('aria-expanded', String(!row.hidden));
});
$('sampleBtn').addEventListener('click', () => {
  q.value = SAMPLE_PROMPT;
  if (!activeTool) setTool('summarize');
  autosize(); syncSend(); refreshPii();
});

/* ───────── Thread rendering ───────── */
const thread = $('thread');
function showThread() { $('empty').hidden = true; }
function scrollDown() { requestAnimationFrame(() => { $('scroll').scrollTop = $('scroll').scrollHeight; }); }
function el(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
}
function userBubble(text, tool) {
  const b = el('div', 'msg user glass');
  if (tool) b.appendChild(el('span', 'tag', TOOLS[tool].label.toUpperCase()));
  b.appendChild(document.createTextNode(text));
  thread.appendChild(b);
}
function blobHtml(cloud) {
  return `<div class="blob think${cloud ? ' cloud' : ''}" aria-hidden="true"><div class="blob-ball"><div class="blob-sweep"></div></div><div class="blob-eyes"><span></span><span></span></div></div>`;
}
function thinking(where) {
  const cloud = where === 'ONLY_IN_CLOUD' || where === 'PREFER_IN_CLOUD' || where === 'VERIFIED';
  const label = where === 'VERIFIED' ? 'Searching Google and checking sources…' : cloud ? 'Thinking in the cloud…' : 'Thinking on this device…';
  const t = el('div', 'thinking', `${blobHtml(cloud)}<span>${label}</span>`);
  thread.appendChild(t);
  return t;
}
function streamCard() {
  const card = el('div', 'msg ai streaming');
  const body = el('div', 'md');
  card.appendChild(body);
  let queued = null;
  return {
    card,
    update(text) {
      queued = text;
      requestAnimationFrame(() => {
        if (queued == null) return;
        body.innerHTML = renderMarkdown(queued);
        queued = null;
        scrollDown();
      });
    },
    finish(r) {
      queued = null;
      card.classList.remove('streaming');
      if (r.grounding) {
        card.classList.add('verified');
        body.innerHTML = withCitations(r.text, r.grounding);
        const src = sourcesBlock(r.grounding);
        if (src) card.appendChild(src);
      } else {
        body.innerHTML = renderMarkdown(r.text);
      }
      card.appendChild(metaRow(r));
    },
  };
}
/* ───────── Grounding: inline [n] citations + source list + required Search suggestions ───────── */
function webChunks(g) { return (g.groundingChunks || []).map((c) => c.web).filter(Boolean); }
function safeUrl(u) { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; } }
function withCitations(text, g) {
  // segment.endIndex is a UTF-8 byte offset into the reply; insert ⟦n⟧ markers from the end backwards.
  const bytes = new TextEncoder().encode(text);
  const marks = new Map();
  for (const sup of g.groundingSupports || []) {
    const end = sup.segment?.endIndex;
    const idx = (sup.groundingChunkIndices || []).filter((i) => g.groundingChunks?.[i]?.web);
    if (end == null || !idx.length) continue;
    marks.set(end, [...new Set([...(marks.get(end) || []), ...idx])]);
  }
  const ends = [...marks.keys()].sort((a, b) => b - a);
  let out = text;
  if (ends.length) {
    const dec = new TextDecoder();
    let tail = bytes.length;
    const parts = [];
    for (const end of ends) {
      if (end > tail || end < 0) continue;
      parts.unshift(dec.decode(bytes.slice(end, tail)));
      parts.unshift(marks.get(end).map((i) => `⟦${i + 1}⟧`).join(''));
      tail = end;
    }
    parts.unshift(dec.decode(bytes.slice(0, tail)));
    out = parts.join('');
  }
  const chunks = g.groundingChunks || [];
  return renderMarkdown(out).replace(/⟦(\d+)⟧/g, (_, n) => {
    const w = chunks[Number(n) - 1]?.web;
    const href = w && safeUrl(w.uri);
    return href ? `<a class="cite" href="${href}" target="_blank" rel="noopener noreferrer" title="${(w.title || '').replace(/"/g, '')}">${n}</a>` : '';
  });
}
function sourcesBlock(g) {
  const list = webChunks(g);
  const box = el('div', 'sources');
  if (!list.length) {
    box.appendChild(el('p', 'no-src', 'No web sources were returned — treat this answer as unverified.'));
    return box;
  }
  box.appendChild(el('h6', '', `Sources (${list.length})`));
  const ol = el('ol');
  (g.groundingChunks || []).forEach((c, i) => {
    if (!c.web) return;
    const href = safeUrl(c.web.uri);
    const li = el('li');
    li.value = i + 1;
    const a = el('a');
    a.textContent = c.web.title || c.web.domain || 'source';
    if (href) { a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    li.appendChild(a);
    ol.appendChild(li);
  });
  box.appendChild(ol);
  const rc = g.searchEntryPoint?.renderedContent;
  if (rc) {
    // Required by Grounding with Google Search terms; isolated in a shadow root so its CSS stays local.
    const host = el('div', 'search-chip');
    host.attachShadow({ mode: 'open' }).innerHTML = rc;
    box.appendChild(host);
  }
  return box;
}

function metaRow({ text, source, ms, firstMs, grounding, question }) {
  const row = el('div', 'meta-row');
  const src = el('span', `src ${grounding ? 'verified' : source === 'on_device' || source === 'in_cloud' ? source : 'unknown'}`);
  src.textContent = grounding ? 'Verified · Google Search' : SOURCE_LABEL[source] || `source: ${source}`;
  src.title = `inferenceSource reported by the Firebase AI Logic SDK: ${source}`;
  row.appendChild(src);
  row.appendChild(el('span', '', firstMs != null ? `first words ${(firstMs / 1000).toFixed(1)} s · done ${(ms / 1000).toFixed(1)} s` : `${(ms / 1000).toFixed(1)} s`));
  if (source === 'on_device') row.appendChild(el('span', 'private-note', '· stayed in this browser'));
  if (!grounding && question) {
    const v = el('button', 'verify-btn', 'Verify with Google ↗');
    v.type = 'button';
    v.title = 'Fact-checks this reply with Google Search. Sends the question and this reply to the cloud.';
    v.addEventListener('click', () => verifyReply(question, text, v));
    row.appendChild(v);
  }
  const copy = el('button', 'copy', 'Copy');
  copy.type = 'button';
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(text); copy.textContent = 'Copied'; } catch { copy.textContent = 'Copy failed'; }
    setTimeout(() => { copy.textContent = 'Copy'; }, 1400);
  });
  row.appendChild(copy);
  return row;
}
function errorCard(err, whichMode) {
  const msg = String(err?.message || err);
  let hint = 'Please try again.';
  if (/on-device|device model|LanguageModel|not available|unavailable/i.test(msg) && whichMode === 'ONLY_ON_DEVICE') {
    hint = 'Gemini Nano isn’t available in this browser. Switch to Auto to let the cloud help.';
  } else if (/app.?check|401|403|permission/i.test(msg)) {
    hint = 'The cloud refused the request (App Check). On-device Private mode still works.';
  } else if (/\b429\b|quota|rate.?limit/i.test(msg)) {
    hint = whichMode === 'VERIFIED'
      ? 'Google Search checking has hit its quota for now. Normal answers still work — try Verify again later.'
      : 'The cloud is busy (quota reached). Private on-device mode still works.';
  } else if (/failed to fetch|network ?error|offline/i.test(msg)) {
    hint = 'Looks like you’re offline. Private mode works without a connection.';
  }
  return el('div', 'msg ai err', `<div class="md"><p><b>Couldn’t finish that.</b> ${hint}</p><p class="private-note"><code>${msg.replace(/[<>&]/g, '')}</code></p></div>`);
}

/* ───────── Calls ───────── */
/** Streams a reply into the place of `placeholder` (a thinking row). Returns { text, source, ms, firstMs }. */
async function runStream(prompt, m, placeholder, question = null) {
  const t0 = performance.now();
  let sc = null;
  let firstMs = null;
  try {
    const opts = {
      onProgress: (p) => { $('fine').textContent = `Preparing Gemini Nano… ${Math.round(p * 100)}%`; },
      onChunk: (text) => {
        if (!text) return;
        if (!sc) {
          firstMs = Math.round(performance.now() - t0);
          sc = streamCard();
          placeholder.replaceWith(sc.card);
        }
        sc.update(text);
      },
    };
    const r = m === 'VERIFIED' ? await askVerified(prompt, opts) : await askStream(prompt, InferenceMode[m], opts);
    const out = { ...r, ms: Math.round(performance.now() - t0), firstMs, question };
    if (!sc) { sc = streamCard(); placeholder.replaceWith(sc.card); }
    sc.finish(out);
    return out;
  } catch (err) {
    (sc ? sc.card : placeholder).replaceWith(errorCard(err, m));
    throw err;
  }
}
function record(r, m) {
  renderBars(pushHistory({ source: r.source, ms: r.ms, at: Date.now(), mode: m }));
}
function setBusy(v) {
  busy = v;
  $('compareBtn').disabled = v;
  syncSend();
}
function takePrompt() {
  const text = q.value.trim();
  if (!text) return null;
  const tool = activeTool;
  q.value = ''; autosize(); refreshPii();
  setTool(null);
  q.blur();
  lastPrompt = { text, tool };
  return lastPrompt;
}
const wrap = ({ text, tool }) => (tool ? TOOLS[tool].wrap(text) : text);

$('composer').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (busy) return; // Chrome destroys an on-device session if a 2nd request starts mid-run
  const p = takePrompt();
  if (!p) return;
  showThread();
  userBubble(p.text, p.tool);
  const m = mode;
  const t = thinking(m);
  scrollDown();
  setBusy(true);
  try {
    const r = await runStream(wrap(p), m, t, p.text);
    record(r, m);
  } catch {
    /* error card already shown */
  } finally {
    setBusy(false);
    checkNano();
    scrollDown();
  }
});

/** Second opinion: cloud + Google Search checks each claim in an earlier (often on-device) reply. */
async function verifyReply(question, answer, btn) {
  if (busy) return;
  btn.disabled = true;
  btn.textContent = 'Verifying…';
  const t = thinking('VERIFIED');
  btn.closest('.msg').after(t);
  scrollDown();
  setBusy(true);
  const prompt = [
    'Fact-check the ANSWER below using Google Search.',
    'For each factual claim write one bullet starting with ✅ Supported, ⚠️ Unclear or ❌ Contradicted, then the claim and a short note.',
    'End with one line: "Verdict: …". Use only what your sources support.',
    '', `QUESTION: ${question}`, '', `ANSWER: ${answer}`,
  ].join('\n');
  try {
    const r = await runStream(prompt, 'VERIFIED', t);
    record(r, 'VERIFIED');
    btn.textContent = 'Verified below ↓';
  } catch {
    btn.disabled = false;
    btn.textContent = 'Verify with Google ↗';
  } finally {
    setBusy(false);
    scrollDown();
  }
}

$('compareBtn').addEventListener('click', async () => {
  if (busy) return;
  const p = q.value.trim() ? takePrompt() : lastPrompt;
  if (!p) {
    q.placeholder = 'Type something, then tap ⇅ to compare on-device vs cloud';
    q.focus();
    return;
  }
  showThread();
  userBubble(p.text, p.tool);
  const box = el('div', 'compare');
  thread.appendChild(box);
  setBusy(true);
  $('compareBtn').classList.add('on');
  const results = {};
  // Sequential on purpose: fair timing, and on-device sessions must not overlap.
  for (const m of ['ONLY_ON_DEVICE', 'ONLY_IN_CLOUD']) {
    const label = m === 'ONLY_ON_DEVICE' ? 'On-device · Gemini Nano' : 'Cloud · Firebase AI Logic';
    const slot = el('div', '');
    slot.appendChild(el('h5', '', label));
    const t = thinking(m);
    slot.appendChild(t);
    box.appendChild(slot);
    scrollDown();
    try {
      const r = await runStream(wrap(p), m, t, p.text);
      record(r, m);
      results[m] = r;
    } catch {
      /* error card already shown */
    }
    scrollDown();
  }
  const d = results.ONLY_ON_DEVICE, c = results.ONLY_IN_CLOUD;
  if (d && c) {
    const faster = d.ms <= c.ms ? ['On-device', c.ms / d.ms] : ['Cloud', d.ms / c.ms];
    box.appendChild(el('div', 'verdict', `${faster[0]} was ${faster[1].toFixed(1)}× faster on this run · on-device text never left the browser`));
  }
  $('compareBtn').classList.remove('on');
  setBusy(false);
  checkNano();
  scrollDown();
});

$('newBtn').addEventListener('click', () => {
  if (busy) return;
  thread.innerHTML = '';
  $('empty').hidden = false;
  lastPrompt = null;
  setTool(null);
  $('scroll').scrollTop = 0;
});

/* ───────── Latency history (local only) ───────── */
function renderBars(list) {
  const host = $('bars');
  host.innerHTML = '';
  $('barsEmpty').hidden = list.length > 0;
  if (!list.length) return;
  const max = Math.max(...list.map((x) => x.ms), 1);
  for (const row of list.slice(0, 8)) {
    const div = el('div', 'bar-row');
    const name = row.mode === 'VERIFIED' ? 'verified' : row.source === 'on_device' ? 'on-device' : row.source === 'in_cloud' ? 'cloud' : row.source || '?';
    div.append(el('span', '', name));
    const track = el('div', 'bar-track');
    const fill = el('div', `bar-fill ${row.source || ''}`);
    fill.style.width = `${Math.max(3, Math.round((row.ms / max) * 100))}%`;
    track.appendChild(fill);
    div.append(track, el('span', '', `${(row.ms / 1000).toFixed(1)} s`));
    host.appendChild(div);
  }
}
renderBars(loadHistory());
syncSend();

import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from 'firebase/ai';
import { app } from './firebase.js';

// Hybrid inference: Gemini Nano in Chrome when available, Firebase AI Logic cloud model otherwise.
// initializeDeviceModel() must be called after a user interaction and before the first on-device prompt.
const ai = getAI(app, { backend: new GoogleAIBackend() });
const cloudModel = import.meta.env.VITE_CLOUD_MODEL;
const DEFAULT_CLOUD_MODEL = 'gemini-3.5-flash-lite'; // SDK default for hybrid (docs, Nov 2026; seen in live calls)

// One behaviour contract for both paths. The cloud reads `systemInstruction`; the on-device
// Prompt API ignores it, so the same text is passed as a system `initialPrompts` entry.
export const SYSTEM = [
  'You are Silicon, a private-first assistant inside the Silicon Hybrid app.',
  'Be concise: answer in under 120 words unless the user asks for more detail. Prefer short bullets.',
  'You cannot browse the internet, so you may not know recent events. When the user shares news,',
  'do not call it true or false: say in one short line that you cannot check live news, then help',
  'using only the facts the user gave. Never invent background, causes, quotes or numbers.',
  'Do not open with a greeting. Only when the whole message is just a greeting, reply with one short greeting.',
  'If a task needs text that was not provided, ask for it in one sentence.',
].join(' ');

const models = new Map();
const ready = new Set();

export function hybridModel(mode = InferenceMode.PREFER_ON_DEVICE) {
  if (!models.has(mode)) {
    // Passing inCloudParams means the SDK no longer fills in its default model, so name it here.
    const inCloudParams = { model: cloudModel || DEFAULT_CLOUD_MODEL, systemInstruction: SYSTEM };
    models.set(
      mode,
      getGenerativeModel(ai, {
        mode,
        inCloudParams,
        onDeviceParams: {
          createOptions: {
            initialPrompts: [{ role: 'system', content: SYSTEM }],
            expectedInputs: [{ type: 'text', languages: ['en'] }],
            expectedOutputs: [{ type: 'text', languages: ['en'] }],
          },
        },
      }),
    );
  }
  return models.get(mode);
}

/** Call from a click handler. onProgress(0..1) reports the on-device model download. */
export async function prepare(mode = InferenceMode.PREFER_ON_DEVICE, onProgress) {
  if (mode === InferenceMode.ONLY_IN_CLOUD || ready.has(mode)) return;
  await hybridModel(mode).initializeDeviceModel(onProgress);
  ready.add(mode);
}

/** Non-streaming call. Returns { text, source } where source is the SDK's inferenceSource. */
export async function ask(prompt, mode = InferenceMode.PREFER_ON_DEVICE, onProgress) {
  await prepare(mode, onProgress);
  const result = await hybridModel(mode).generateContent(prompt);
  return { text: result.response.text(), source: result.response.inferenceSource ?? 'unknown' };
}

/**
 * Streaming call: onChunk(fullTextSoFar, source) fires as tokens arrive (on-device or cloud).
 * Resolves to { text, source } from the SDK's aggregated response.
 */
export async function askStream(prompt, mode = InferenceMode.PREFER_ON_DEVICE, { onProgress, onChunk } = {}) {
  await prepare(mode, onProgress);
  const result = await hybridModel(mode).generateContentStream(prompt);
  let text = '';
  let source = 'unknown';
  for await (const chunk of result.stream) {
    source = chunk.inferenceSource ?? source;
    let piece = '';
    try { piece = chunk.text(); } catch { piece = ''; }
    text += piece;
    onChunk?.(text, source);
  }
  const final = await result.response;
  let finalText = text;
  try { finalText = final.text() || text; } catch { /* keep streamed text */ }
  return { text: finalText, source: final.inferenceSource ?? source };
}

/* ───────── Verified mode: cloud + Grounding with Google Search ───────── */
// Search needs the cloud, so this model is ONLY_IN_CLOUD. Usage requirements: the Search
// suggestions chip (searchEntryPoint.renderedContent) must be shown with grounded answers.
export const VERIFY_SYSTEM = [
  'You are Silicon Verify, a careful fact-checker. Use Google Search before answering.',
  'Answer in under 150 words with short bullets. State only what your sources support;',
  'if sources disagree or are missing, say so plainly. Include dates for news.',
].join(' ');

let verifiedModel = null;
function getVerifiedModel() {
  if (!verifiedModel) {
    verifiedModel = getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_IN_CLOUD,
      inCloudParams: {
        model: import.meta.env.VITE_VERIFY_MODEL || cloudModel || DEFAULT_CLOUD_MODEL,
        systemInstruction: VERIFY_SYSTEM,
        tools: [{ googleSearch: {} }],
      },
    });
  }
  return verifiedModel;
}

/**
 * Grounded streaming call. Resolves to { text, source, grounding } where grounding is the
 * SDK's GroundingMetadata (chunks = sources, supports = which sentence each source backs).
 */
export async function askVerified(prompt, { onChunk } = {}) {
  const result = await getVerifiedModel().generateContentStream(prompt);
  let text = '';
  let source = 'in_cloud';
  for await (const chunk of result.stream) {
    source = chunk.inferenceSource ?? source;
    let piece = '';
    try { piece = chunk.text(); } catch { piece = ''; }
    text += piece;
    onChunk?.(text, source);
  }
  const final = await result.response;
  let finalText = text;
  try { finalText = final.text() || text; } catch { /* keep streamed text */ }
  const grounding = final.candidates?.[0]?.groundingMetadata ?? null;
  return { text: finalText, source: final.inferenceSource ?? source, grounding };
}

export { InferenceMode };

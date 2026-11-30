# Silicon Hybrid

**A private-first AI desk for Chrome.** Gemini Nano runs drafts on your device. Firebase AI Logic handles cloud work, but only in the modes you choose. Each reply says where it actually ran.

*#BuildHybridAI 2026 entry, Web / Chrome track. Made by Lexcore Enterprises Pvt Ltd (Cortina Lab).*

**Live:** https://lexcore-hybrid-ai.web.app (Firebase Hosting). The hosted build has no App Check debug token, so the cloud path needs App Check to be configured on the production key. On-device mode runs in Chrome with Gemini Nano.

---

## Why

People paste meeting notes, client emails and personal paperwork into AI chats every day, and they can't tell where that text goes. Silicon Hybrid makes that clear:

- **Auto**: tries Gemini Nano in the browser first and uses the cloud only if the device can't answer.
- **Private**: Gemini Nano only. The text never leaves this Chrome profile.
- **Power / Cloud**: Firebase AI Logic in the cloud, for heavier reasoning.
- **Proof, not promises**: every reply carries the SDK's own `inferenceSource` (`on_device` or `in_cloud`) and its measured latency. The app shows that field as it comes back.

## Features

| Feature | What it does |
|---|---|
| Hybrid inference, 4 modes | `PREFER_ON_DEVICE`, `ONLY_ON_DEVICE`, `PREFER_IN_CLOUD`, `ONLY_IN_CLOUD` via Firebase AI Logic |
| Source badge on every reply | Shows the SDK-reported `inferenceSource` and latency. On-device replies are marked "stayed in this browser" |
| Compare ⇅ | Runs the same prompt on-device and then in the cloud (sequentially, for fair timing) and shows both answers with a speed verdict |
| Personal-data heads-up | A local regex check (no AI, no network) flags email, phone and long-number patterns and offers one-tap **Private mode** |
| Tools | Summarise · Extract action items · Privacy review before sharing · Rewrite in plain English |
| Recent runs | Latency bars stored only in this browser (`localStorage`) |
| Honest errors | If Nano is missing, App Check fails or the network drops, the reply says so and suggests a mode that will work |
| Frosted-glass UI | Phone-first chat with an animated "Double Light" mascot (dark sphere = on-device, light sphere = cloud) and a press glow. Works from 320 px to desktop |

## How Firebase AI Logic is used

- `src/firebase.js`: `initializeApp` plus **App Check** (`initializeAppCheck`). A debug token is used in development.
- `src/ai.js`:
  - `getAI(app, { backend: new GoogleAIBackend() })`
  - then `getGenerativeModel(ai, { mode: InferenceMode.* })`
  - then `initializeDeviceModel()`, which runs after a user gesture and reports download progress
  - then `generateContent()`
  - It returns `{ text, source: response.inferenceSource }`.
- `src/main.js`: the UI. One request runs at a time, because Chrome destroys an on-device session if a second prompt starts mid-run.

## Measured

Measured on 23 Nov 2026 on a Linux laptop with Chrome stable and Gemini Nano status `available`:

| Path | Result |
|---|---|
| Auto → on-device, first call (includes `initializeDeviceModel`) | `on_device`, 7.3 s |
| Cloud only (Firebase AI Logic) | `in_cloud`, 3.4 s |
| Prefer on-device, warm (13 Nov harness run) | `on_device`, 0.88 s |

Cloud latency depends on the network. One run over a slow link took 54 s.

## Run it locally (about 5 min)

```bash
npm install
cp .env.example .env    # fill in your Firebase web config
npm run dev             # open the printed URL in Chrome
```

1. Create a Firebase project. Enable **AI Logic** with the Gemini Developer API, and add a web app.
2. Turn on **App Check**. For local dev, set `VITE_APPCHECK_DEBUG=true`, then register the debug token that is printed in the browser console under *App Check → Manage debug tokens*.
3. To get on-device answers, use Chrome with built-in AI (Gemini Nano) available. You can check this at `chrome://on-device-internals`. Without Nano, Auto falls back to the cloud and the badge shows `in_cloud`.

## Limits

- Not medical, legal or financial advice.
- On-device AI depends on Chrome version, GPU/RAM and free disk space. On unsupported machines only the cloud modes work.
- The personal-data heads-up is a simple pattern match, not a guarantee.
- Latency history is demo telemetry and lives only in your browser.

## Built during the competition

- All code in this repository was written during the #BuildHybridAI window (from 11 Nov 2026).
- The visual language (frosted glass, press glow, "Double Light" mascot) comes from our own earlier design prototypes for *Silicon AI*, a separate Lexcore product. No code from that product is included here.

## AI assistance

Built by Lexcore Enterprises Pvt Ltd (Cortina Lab) with AI coding assistants under human direction:
- **Claude (Anthropic)**: architecture, integration, UI, review and testing.
- **Grok (xAI)**: the first prototype draft.

We reviewed and tested every part. The numbers above come from our own runs.

## Licence

[Apache-2.0](LICENSE) © 2026 Lexcore Enterprises Pvt Ltd

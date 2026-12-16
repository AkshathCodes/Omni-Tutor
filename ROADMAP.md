# Omni Tutor roadmap

## Phase 0 · Foundation

- [x] Inspect Windows, hardware, Node, and the existing Ollama model inventory.
- [x] Inspect candidate code, license files, and official provider documentation.
- [x] Pin the MIT Windows starter and document the architecture and privacy boundaries.

## Phase 1 · Windows tutor

- [x] Implement a Windows workspace, global activation shortcut, compact companion and overlay.
- [x] Implement explicit active-window or display capture with a temporary preview.
- [x] Verify the Win32 window-capture and Windows speech helpers using synthetic fixtures.
- [x] Verify real Ollama streaming and offline sample behavior at the component level.
- [x] Produce an unsigned installer, ZIP and x64 executable.
- [ ] Pass the native desktop smoke test. Windows Application Control blocked the app launch,
  so shortcut, overlay, live capture, mic, and spoken response still need a permitted end-to-end run.

## Phase 2 · Everyday interaction

- [x] Design an independent theme, annotate a vector demo and inspect the browser-rendered
  dark/light workspace and compact companion.
- [x] Add a top-center desktop notch with an integrated session dashboard.
- [x] Provide reduced motion, keyboard submission, streaming status, and an interruption control.
- [ ] Test actual Windows focus, tray behavior, overlays, device recovery, and DPI changes.
- [ ] Benchmark desktop startup, microphone-to-text delay, playback, and interruption.

## Phase 3 · Providers and voice

- [x] Integrate the official ChatGPT DevKit for browser OAuth, protected storage, account
  controls, model discovery, and cancellable text/image streaming.
- [x] Verify the ChatGPT transport and plan-limit behavior against synthetic responses.
- [x] Stream microphone input to Windows speech recognition and verify with generated speech.
- [x] Install and measure streaming Zipformer on synthetic English speech, including a warm turn.
- [ ] Check live Luna availability and benchmark science vocabulary with a physical microphone.
- [x] Capture the active window while the hotkey is held, transcribe on release, and route
  the approved screenshot and question to ChatGPT for an optional desktop mark.
- [ ] Verify live account consent, inference, renewal, capture support, and disconnect.
- [ ] Implement Gemini Live and the optional Platform API, real-time transcription, voice
  selection, hands-free interaction, and provider-level usage and spending controls.

## Phase 4 · Visual tutoring

- [x] Stream cumulative diagrams and pace the cursor with Kokoro clip durations.
- [ ] Measure audible synchronization and interruption latency on physical devices.

- [x] Validate frame-bound marks and reject uncertain, stale, or out-of-range geometry.
- [x] Add exact-label Windows accessibility pointing and an animated, click-through blue pointer.
- [x] Present guided steps during generation and draw either on the current page or on a temporary diagram canvas.
- [x] Draw standalone and screen-grounded diagrams on a white desktop canvas with progressive strokes and Comic Sans labels.
- [ ] Verify drawing accuracy with live Frontier across real study windows.
- [ ] Measure real-model pointing precision on lecture slides, code, and circuit diagrams.
- [ ] Add calibrated OCR/UI Automation, region capture, and math rendering.

## Phase 5 · Course workspaces

- [x] Implement opt-in conversation history and deletion.
- [ ] Add course workspaces, searchable notes, PDF ingestion and page citations, editable
  learning memory, mastery tracking, and exam practice.

- [ ] Measure live Kokoro audio onset and cursor drift across devices. Timing currently
  follows playback calls and clip duration, with no word-level alignment.

## Phase 6 · Release

- [ ] Verify display scaling and multiple monitors, complete accessibility checks, test an
  allowed clean installation, and finish security and performance review.

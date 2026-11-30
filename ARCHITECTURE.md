# Architecture

## Foundation decision

| Source | What the code provides | Why it fits or where it falls short |
| --- | --- | --- |
| [tekram/clicky-windows](https://github.com/tekram/clicky-windows), pinned at `c935b10`, April 2026 | MIT Electron/TypeScript Windows port. Global shortcut, transparent click-through cursor animation, desktop capture, voice adapters, and Electron Forge packaging. | Selected. The app reuses the Windows shell pattern, overlay mapping, WAV serialization, and build tooling. The upstream Electron 33 runtime was out of support. Its broad image capture, IPC, and speech shell paths were replaced. |
| [farzaa/clicky](https://github.com/farzaa/clicky), `e71105c`, October 2026 | MIT SwiftUI and ScreenCaptureKit implementation with worker-backed AI, speech recognition, and speech synthesis. | The reference for the interaction. Apple capture/overlay APIs and the cloud-backed worker make it unsuitable as the Windows base. |
| [mesomya/clicky-windows](https://github.com/mesomya/clicky-windows), `d653924`, July 2026 | WPF port with NAudio, local Whisper, cursor animation, and a self-test. Its LICENSE declares MIT. | The repository documents a second-press issue and relies on Claude Code CLI, broad GDI capture, and Edge voice. This computer had no .NET SDK on PATH. |
| [odzorp/Heyclicky-windows](https://github.com/odzorp/Heyclicky-windows), `21ea8f7`, October 2026 | MIT Python candidate with Ollama, speech, overlay, and tutoring extensions. | Independently reviewed its source structure and dependencies. The longer Python/Qt runtime path and broader surface made the small existing Electron shell the more direct Windows foundation. |
| [HeyClicky](https://www.heyclicky.com/) | Commercial interaction reference for voice, a cursor-side companion, and contextual pointing. | Used for interaction research. Omni Tutor has its own name treatment, artwork, layout, palette, and educational lesson. |

The host reported Windows build 26200, Node.js 24.19.0, npm 11.17.0, Intel Core Ultra 9 275HX,
24 logical processors and about 31.4 GiB of available physical capacity. Intel graphics was
reported by one registry adapter entry. Four Ollama models were already installed. No new
model download was needed. Electron 45.5.0 is pinned. [Electron releases](https://releases.electronjs.org/)

## Implementation

- **Trusted shell.** `src/tutor/main.ts` owns the global shortcut, native UI windows, Chromium
  microphone permission, session state, and typed/validated IPC. Renderers are sandboxed and
  context-isolated. Views receive text through a limited preload interface. The overlay has
  only two read-side messages and ignores Windows mouse input.
- **Top-center notch.** One transparent, always-on-top Electron window shares the
  main-process session with the full workspace. Its collapsed state shows the tutor status.
  Opening it expands in place to show the overview, tutor, recent sessions, and settings.
  Bounds are computed in display work-area coordinates, including secondary monitors.
  During push-to-talk, the cursor indicates listening and the notch stays compact. Release
  opens the review pane. A verified mark lets the pointer move from the cursor to the target.
  These interaction choices follow the public Clicky capture-to-pointer flow.
  [Clicky companion source](https://github.com/farzaa/clicky/blob/main/leanring-buddy/CompanionManager.swift)
- **Windows surface selection.** `windows.ts` registers one Win32 hotkey and watches the
  registered keys for release while held. It records the foreground HWND on activation and
  captures that window with Win32 PrintWindow in full-content mode so composited windows such
  as Windows Terminal can be read. Manual capture can select a window or display.
  Before drawing an automatic mark, the app checks the foreground window, pixels, and geometry.
  Foreground and capture checks run in the same Win32 capture process. Renderers fetch the JPEG
  once per capture ID and receive capture metadata in subsequent state updates.
- **Providers.** The offline demo, fixed-loopback Ollama adapter, and official ChatGPT DevKit
  share a structured tutoring prompt and streaming turn model. The Local and Frontier toggle
  selects the provider independently of the question's teaching depth. Ollama validates that a model resolves to an installed weights
  blob before sending conversation content. ChatGPT discovery and OpenAI inference are
  user-driven. A native confirmation approves one question and, for a hotkey turn, one JPEG.
  The cloud connection stays in the main process. Screen turns return an explanation and an
  optional mark with validated coordinates. Frontier uses low reasoning effort for ordinary
  turns and medium for explicitly guided lessons. Voice playback is local.
  Direct pointing commands first try a unique exact accessibility name in the captured
  HWND. A successful lookup draws the mark locally without model inference. Pixel checks
  use the exact labeled region and surrounding pixels for this path. Cloud marks verify
  the full screenshot because the rest of the image can inform the model's choice. On a
  verified frame, a nearby exact accessibility label can refine a circle, box, or underline
  without another inference request.
- **Speech and visual feedback.** Chromium records at most 30 seconds and converts the audio
  to 16 kHz PCM. A deterministic energy check skips silent input. The optional Whisper Tiny
  English model runs locally on the CPU with WAV over stdin. Windows System.Speech provides
  local fallback recognition and prefers an installed female Windows voice for responses. Annotations
  use normalized bounds, a frame ID, a freshness window, and a confidence threshold. Renderer
  output uses text nodes, and visual types are allowlisted. Speech can start while the mark
  is being verified. The cursor skips IPC updates when its position and state are unchanged.
- **Persistence.** `store.ts` validates data loaded from JSON and atomically replaces the settings
  file. Saving conversation text is off by default. The default Windows profile uses Local AppData. OAuth credentials and optional history use
  Electron safeStorage and Windows DPAPI. No central service is required.

## HeyClicky behavior studied

| Public behavior | Omni Tutor implementation |
| --- | --- |
| Hold the shortcut for screen-aware voice help. The top notch holds chat and settings. [HeyClicky for Windows](https://www.heyclicky.com/for-windows) | Capture the foreground window on press, show listening near the cursor, and open the request preview on release. |
| Move the companion toward the target and speak the explanation. [Open-source Clicky overlay](https://github.com/farzaa/clicky/blob/main/leanring-buddy/OverlayWindow.swift) | Bind returned coordinates to the approved screenshot and verify the window before drawing an overlay. |
| Present a guided walkthrough in steps. [HeyClicky changelog](https://www.heyclicky.com/changelog) | Present and narrate the first complete teaching step while the same ChatGPT request generates the rest. Advance with Next step. Each step can draw on the page or show a temporary click-through illustration. |

The earlier Clicky source describes its capture, reasoning, speech, and overlay pipeline. The
maintainer describes subsequent HeyClicky development as private. The table uses public
behavior for the current product. [Clicky README](https://github.com/farzaa/clicky)

Omni checks the original window's identity, geometry and the pixels under a guided drawing before putting ink on screen. Windows samples the drawing region for occlusion. A separate canvas uses renderers for sequences, pressure gradients, and sketches with bounded shapes and text. Guided narration uses local Windows speech with sentence pauses and small pacing changes.

## Later phases

Gemini Live provides PCM audio, image context, interruptions, transcription and session
management over a stateful WebSocket. Its Developer API key, limits, and billing are separate
from a consumer subscription. The app currently ships without a Gemini transport, API key
setup or API usage claims. [Live API](https://aistudio.google.com/docs/live-api) ·
[API billing](https://aistudio.google.com/docs/billing)

Possible tools to evaluate after the Windows interaction passes include whisper.cpp or Faster
Whisper for better local recognition, Silero for local voice activity detection, and Kokoro for
speech quality. Windows UI Automation and OCR would add independent grounding evidence. PDF.js
and SQLite FTS5 are candidates for page-cited retrieval. Add semantic search, KaTeX, and
diagram tools when their integration is justified by validated tutoring workflows.

The `src/main`, `src/renderer` and old upstream docs in the repository record the starter.
The production TypeScript graph and Forge package use `src/tutor` and the required WAV helper.

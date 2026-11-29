# Verification

Tested on November 28, 2026, on Windows build 26200, x64, with Node.js 24.19.0.

| Check | Observed result |
| --- | --- |
| `npm test` | TypeScript compiled with Forge 8 and the explicit Node typings. Ten tests passed with zero failures, including notch geometry on a secondary monitor and a constrained work area. Covered opt-in history deletion, annotation validation, stream completion/cancellation, Ollama cloud-alias rejection, and ChatGPT image/plan-limit handling against synthetic transport. |
| `node tests/windows-capture.cjs` | Windows returned the 908 × 604 JPEG from the specifically requested synthetic HWND and rejected a mismatched owning PID. This verifies the native helper. |
| `node tests/windows-speech.cjs` | Windows generated 83,200 PCM bytes and the real local recognition backend returned “This is a test of the local tutor.” No real microphone was used. |
| Ollama loopback adapter | Four existing models were admitted by the local-weight check. Both Qwen 3.5 models streamed a correct 2 A result for an Ohm's law fixture. The local vision model identified the lavender and navy panels in the synthetic captured window. Small-model first text measured about 9.6 s on the first run and 30–160 ms on warm runs. One 4B sample took about 70 s to first text. These are sample adapter timings, not desktop or voice timings. |
| Chromium renderer with a synthetic Electron bridge | Visually inspected the study desk, force lesson annotation, light settings, and collapsed and expanded notch. Exercised notch expansion, session opening and creation, keyboard submission, and Escape collapse with a synthetic desktop bridge. |
| `npm ci` and `npm run build` | Reinstalled the locked dependencies and built the Omni Tutor 0.2.0 Windows x64 installer and portable ZIP. |
| `npm audit` | Zero listed npm vulnerabilities after updating the Forge tools and patching one transitive dependency. |
| Native Electron smoke | Windows Application Control returned “An Application Control policy has blocked this file” for the development runtime and the packaged executable. Native integration, clean installation, and multi-monitor behavior remain unverified. |

## Run checks on an allowed Windows system

Run `npm ci`, `npm test`, `node tests/windows-capture.cjs`, and
`node tests/windows-speech.cjs`. The Windows fixture tests use generated content.

For the desktop smoke test, run these commands in PowerShell from the repository. Keep the
synthetic fixture in front while the test invokes the global shortcut. The harness takes
screenshots only of the synthetic lesson and Omni Tutor views.

```powershell
npm run compile
$env:OMNI_TEST_OUTPUT = Join-Path $env:TEMP ('OmniTutor-QA-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $env:OMNI_TEST_OUTPUT
& (node -p 'require("electron")' | Select-Object -Last 1) tests/electron-smoke.cjs
```

Set `OMNI_TEST_OLLAMA=0` to skip the loopback test when no model is installed. A live
ChatGPT acceptance run additionally needs account approval, an eligible model, and user consent
for a synthetic test question. No OAuth sign-in or live OpenAI inference was performed in this
session. Gemini Live, math rendering, PDF retrieval, and course memory are roadmap items.

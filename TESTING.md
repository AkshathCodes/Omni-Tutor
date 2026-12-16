# Verification

The Windows voice-flow fixture uses a simulated 15-second clip to check that the cursor keeps drawing past the former 2.2-second cap. It checks two cumulative streamed steps and one-line speech lookahead. A separate two-line Kokoro playback check measured 3051 ms and 1579 ms of synthesized audio. The interval between completion and the next playback callback was below one millisecond on that run. Speaker latency and physical interruption still need a manual check.

| Command or check | Observed result |
| --- | --- |
| `npm test` | 23 tests passed, 0 failed. Includes Local and Frontier routing, screen-question detection, settings migration, early screen-answer streaming, guided lessons, and JPEG input. |
| `tests/electron-notch-privacy.cjs` in Windows Electron | Simulated shortcut edges with a Chromium test microphone and a synthetic GPT-6.1 Terra connection. Verified the compact listening state, screenshot preview, canceled and approved sends, the corrected mark at the expected desktop coordinates, and suppression when target pixels changed. The stationary cursor skipped repeated position updates. Also verified the slim notch and DPAPI-encrypted history. |
| `tests/windows-capture.cjs` | Real Win32 capture and accessibility lookup on a synthetic window. A unique label returned normalized bounds. Win32 rejected the covered drawing region and accepted the visible part of the same window. |
| Windows Terminal capture check | The rebuilt production capture returned a 960 × 1032 image of the approved Terminal window in memory. The earlier capture mode failed on the same window. |
| `npm run audit:privacy` | Scanned the Git index and reachable history for private runtime filenames and known credential formats. The audit also runs in GitHub Actions. |
| `npm run build` | Produced the Windows x64 installer and portable ZIP. |
| Native capture and voice fixtures | Windows captured the exact synthetic study window and rejected a mismatched process. Windows speech and the actual Whisper Tiny CPU runtime recognized a 2.6-second generated sentence. Whisper took 625 ms in this run. A missing runtime fell back to Windows speech. Silence and pre-canceled input bypassed recognition. A local Ollama vision model identified the fixture's lavender and navy panels. No real microphone or private screen material was used. |

An earlier walkthrough used live GPT-6.1 Terra with a synthetic force diagram. The new label alignment was tested with the Windows fixture. The physical shortcut, a live microphone, clean installer operation, and multiple physical monitors still need a separate pass.

## Repeat checks

Run `npm ci`, `npm test`, `npm run audit:privacy`, and `npm run build`. For the native privacy smoke test, use PowerShell in the checkout.

```powershell
npm run compile
$env:OMNI_TEST_OUTPUT = Join-Path $env:TEMP ('OmniTutor-QA-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $env:OMNI_TEST_OUTPUT
& .\node_modules\electron\dist\electron.exe tests/electron-notch-privacy.cjs
```

Start the development app once to resolve the Electron binary if it is absent. The native test uses generated content and an isolated temporary app profile. To check the optional voice installation, set `OMNI_WHISPER_HOME` to `%LOCALAPPDATA%\Omni Tutor\voice` and run `node tests/windows-speech.cjs`.

The native lesson fixture holds the simulated model response open until the first step draws and reaches the speech function. It then releases the next step and checks the temporary canvas. For live practice with a connected ChatGPT account, set `OMNI_STUDY_CASES` to a local JSON manifest of approved PNG crops and `OMNI_STUDY_OUTPUT` to a local output folder. Run Electron with `tests/electron-study-walkthrough.cjs`. Entries contain `id`, `image`, `page`, and `question`. The run records the first-step and total response times. Set `OMNI_STUDY_SPEAK=1` to hear narration.

The native companion fixture verifies that the workspace stays closed at startup, typed and hotkey questions stay in the companion, and Local makes no ChatGPT request. It also checks that a shortcut pressed in the companion reuses the selected study window and that a missing capture leaves the transcript for an explicit text-only send. It intercepts playback and uses synthetic responses for both providers.

The screen-question fixture checks that Frontier receives both a manually staged screenshot and a newly captured window for a typed screen question. Without a capture or selected window, no provider is called.

Run `tests/electron-voice-flow.cjs` with Windows Electron to check desktop drawings. It verifies that a screen-grounded sketch receives the selected screenshot, a missing capture skips the provider, and the white canvas appears with progressive strokes and Comic Sans labels. It also verifies that the Frontier adapter routes a spoken flowchart request into a desktop drawing with a mocked model response. A live GPT-6.1 Terra run generated and rendered a flowchart from a synthetic heap slide in about seven seconds. `node tests/windows-capture.cjs` verifies that the shortcut monitor initializes and that native capture rejects the taskbar as a study window. The physical Ctrl + Left Alt gesture still needs a manual check.
## Playback synchronization

The local English encoder from `sherpa-onnx-streaming-zipformer-en-2023-06-26` declares `zipformer2`. Keep that type aligned with the encoder if replacing the model. [Sherpa's recognizer implementation](https://github.com/k2-fsa/sherpa-onnx/blob/master/sherpa-onnx/python/sherpa_onnx/online_recognizer.py) explains the extra model load during automatic detection. Omni runs one silent decode on a separate stream at startup.

Two fresh runs of `node tests/windows-speech.cjs` on the development PC returned the first transcript 38 ms and 36 ms after simulated release. The fixture streams a 2.6-second generated sentence while the worker loads. Shorter recordings immediately after launch can still incur startup latency. A cancelled recording between turns checks that old audio does not leak into the next transcript.

With Zipformer installed, the speech fixture runs two turns through one recognizer. It measures time after simulated release, excluding model startup during the recording. The Electron voice-flow fixture includes a synthetic five-solid projection. The model responses are fixtures, so live science diagram selection and accuracy need separate review.

Run `node tests/windows-speech.cjs` with a Windows speech language installed to measure release-to-transcript latency on generated audio. Run `node_modules\.bin\electron.cmd tests/electron-streaming.cjs` to verify the fake microphone sends PCM before release, and that a mocked Luna turn receives only text. Set `OMNI_TIMINGS=1` to print local stage timings without prompts or audio. Mock provider timings do not measure network latency.

Run `node_modules\.bin\electron.cmd tests/electron-voice-flow.cjs` after compiling.
The synthetic test delays a renderer acknowledgment, checks that the next sentence waits,
and interrupts a second turn. It also renders a two-resistor voltage divider.
Live audio latency still needs measurement with Kokoro and a physical output device.

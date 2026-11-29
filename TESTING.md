# Verification

| Command or check | Observed result |
| --- | --- |
| `npm test` | 16 tests passed, 0 failed. Includes exact pointing commands, ChatGPT screen-turn routing, JPEG input, structured output, and text-only behavior for ordinary Deep learning. |
| `tests/electron-notch-privacy.cjs` in Windows Electron | Simulated shortcut edges with a Chromium test microphone and a synthetic ChatGPT connection. Verified the compact listening state, screenshot preview, canceled and approved sends, the pointer overlay at the expected desktop coordinates, local annotation without model calls, and suppression when the target pixels changed. Also verified the slim notch and DPAPI-encrypted history. |
| `tests/windows-capture.cjs` | Tested the real Win32 capture and accessibility lookup on a synthetic WinForms window. A unique label returned normalized bounds. Duplicate, missing, and wildcard labels produced no match. |
| `npm run audit:privacy` | Scanned the Git index and reachable history for private runtime filenames and known credential formats. The audit also runs in GitHub Actions. |
| `npm run build` | Produced the Windows x64 installer and portable ZIP. |
| Native capture and voice fixtures | Windows captured the exact synthetic study window and rejected a mismatched process. Windows speech and the actual Whisper Tiny CPU runtime recognized a 2.6-second generated sentence. Whisper took 625 ms in this run. A missing runtime fell back to Windows speech. Silence and pre-canceled input bypassed recognition. A local Ollama vision model identified the fixture's lavender and navy panels. No real microphone or private screen material was used. |

An earlier full desktop smoke test stopped before screen capture when Windows did not focus the synthetic study window. Test the physical shortcut and a live microphone on the intended desktop. Live ChatGPT vision still needs a signed-in, eligible account and an approved screenshot. Clean installer operation and multiple physical monitors still need a separate pass.

## Repeat checks

Run `npm ci`, `npm test`, `npm run audit:privacy`, and `npm run build`. For the native privacy smoke test, use PowerShell in the checkout.

```powershell
npm run compile
$env:OMNI_TEST_OUTPUT = Join-Path $env:TEMP ('OmniTutor-QA-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $env:OMNI_TEST_OUTPUT
& .\node_modules\electron\dist\electron.exe tests/electron-notch-privacy.cjs
```

Start the development app once to resolve the Electron binary if it is absent. The native test uses generated content and an isolated temporary app profile. To check the optional voice installation, set `OMNI_WHISPER_HOME` to `%LOCALAPPDATA%\Omni Tutor\voice` and run `node tests/windows-speech.cjs`.

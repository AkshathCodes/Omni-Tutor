# Verification

| Command or check | Observed result |
| --- | --- |
| `npm test` | 13 tests passed, 0 failed. Covered notch geometry, Deep learning routing, reasoning-model filtering, question selection, stream handling, Ollama cloud-alias rejection, history encryption plumbing, and inherited-header rejection. |
| `tests/electron-notch-privacy.cjs` in Windows Electron | The real notch expanded and collapsed. The test intercepted the Windows confirmation and used a synthetic ChatGPT connection. Canceling dispatched nothing. Confirming dispatched one question. Windows DPAPI encrypted the saved fixture conversation. |
| `npm run audit:privacy` | Scanned the Git index and reachable history for private runtime filenames and known credential formats. The audit also runs in GitHub Actions. |
| `npm run build` | Produced the Windows x64 installer and portable ZIP. |
| Native capture and voice fixtures | Windows captured the exact synthetic study window and rejected a mismatched process. Windows recognized a generated sentence. A local Ollama vision model identified the fixture's lavender and navy panels. No real microphone or private screen material was used. |

The full desktop smoke test stopped before screen capture when Windows did not give the synthetic study window foreground focus. Live ChatGPT inference requires user sign-in, an eligible model, and explicit confirmation of a question. Clean installer operation and multiple physical monitors still need a separate pass.

## Repeat checks

Run `npm ci`, `npm test`, `npm run audit:privacy`, and `npm run build`. For the native privacy smoke test, use PowerShell in the checkout.

```powershell
npm run compile
$env:OMNI_TEST_OUTPUT = Join-Path $env:TEMP ('OmniTutor-QA-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $env:OMNI_TEST_OUTPUT
& .\node_modules\electron\dist\electron.exe tests/electron-notch-privacy.cjs
```

Start the development app once to resolve the Electron binary if it is absent. The native test uses generated content and an isolated temporary app profile.

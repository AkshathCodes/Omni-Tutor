# Omni Tutor

Omni Tutor is a Windows learning companion for electrical engineering and computer science. Click the top-center blue slit to type a question, or hold **Ctrl + Left Alt** in a study window to capture it and ask out loud. Answers appear in the companion. Open **Dashboard** for settings and sessions.

[Windows downloads](https://github.com/AkshathCodes/Omni-Tutor/releases)

## Sign in for ChatGPT reasoning

1. Open **Dashboard**, choose **Settings**, then click **Continue with ChatGPT**.
2. In your browser, choose your ChatGPT workspace and allow plan usage. Return to Omni Tutor and select a reasoning model from your account.
3. Turn on **Use my ChatGPT plan**, then select **Frontier** to ask ChatGPT. Use **Local** to ask your configured local model.

The integration signs in with ChatGPT OAuth without a Platform API key. Model and usage availability depend on your account. [Official plan usage guide](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)

## Ask about the active window

1. Focus your study window, hold **Ctrl + Left Alt**, and speak when the blue cursor shows Omni is listening. Release either key to hear the answer without opening the companion. Enable automatic Frontier sending once in Settings to send the selected screenshot with each Frontier question.
2. Try **Circle Run** or **Point to Save As**. Omni can mark a unique accessible label on the captured window locally. Choose a vision-capable model for broader questions about the screenshot.
3. Keep the study window visible. Omni draws a temporary mark when it verifies that the drawing area still matches the captured page.

You can also focus the study window, click the blue slit, and type **What is on my screen?** Omni takes a new screenshot of that selected window. A screenshot attached using **Screen** is available to either provider.

## Study locally

- **Local** uses the selected Ollama model. The optional offline demo includes three sample lessons. Select your installed model in **Settings**.
- Use **Mic** to dictate a question you want to edit before sending. **Speak responses** uses Kokoro when installed and uses no ChatGPT allowance. **Stop** or **Esc** cancels an active turn.
- Windows x64 can use the optional **Whisper Tiny** English model for local dictation. Run `scripts/install-local-voice.ps1` in PowerShell and restart Omni Tutor. The script checks both downloads against published SHA-256 hashes. Settings shows which engine is available.
- **Sessions** shows conversations for this run. Enable **Save conversation history** if you want encrypted local history restored next time.

## Install or build

The Windows x64 installer and portable ZIP are unsigned prerelease builds. For a source build, use Windows x64 and Node.js 24. Run `npm ci`, `npm test`, then `npm start`. Run `npm run build` for the installer and ZIP.

[Architecture](ARCHITECTURE.md) · [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Testing](TESTING.md) · [Attributions](ATTRIBUTIONS.md) · [Roadmap](ROADMAP.md)

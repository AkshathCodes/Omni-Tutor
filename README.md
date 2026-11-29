# Omni Tutor

Omni Tutor is a Windows learning companion for electrical engineering and computer science. Click the top-center blue slit to open the dashboard, or hold **Ctrl + Shift + Space** over a study window to capture it and ask out loud.

[Windows downloads](https://github.com/AkshathCodes/Omni-Tutor/releases)

## Sign in for ChatGPT reasoning

1. Click **Deep learning** on the notch dashboard, then **Continue with ChatGPT**.
2. In your browser, choose your ChatGPT workspace and allow plan usage. Return to Omni Tutor and select a reasoning model from your account.
3. Turn on **Use my ChatGPT plan**. This enables ChatGPT for Deep learning questions and hotkey screen tutoring.

The integration signs in with ChatGPT OAuth without a Platform API key. Model and usage availability depend on your account. [Official plan usage guide](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)

## Ask about the active window

1. Hold **Ctrl + Shift + Space** over your study window and speak. The blue cursor shows when Omni is listening. Release to open the notch and edit the local transcript.
2. Try a direct command such as **Circle Run** or **Point to Save As**. Omni can mark a unique accessible label on the captured window locally. For questions that need visual reasoning, choose **Ask**, then **Send to ChatGPT** to approve the screenshot and question.
3. Keep the study window active. The blue pointer moves to the target and Omni draws a temporary mark when the window still matches the capture. If the window changes or loses focus, the mark stays in the screenshot preview.

## Study locally

- **Fast** uses your chosen local provider. The offline demo includes three sample lessons. If you have Ollama, select it in **Settings** and refresh the installed models.
- **Ask with a screenshot** opens Fast mode and its capture controls. Select the active study window or a display, then preview the frame. Choose a local vision model for screenshot questions.
- Use **Mic** to dictate a question and edit the local transcript before sending. **Speak responses** uses the installed Windows voice. **Stop** or **Esc** cancels an active turn.
- Windows x64 can use the optional **Whisper Tiny** English model for local dictation. Run `scripts/install-local-voice.ps1` in PowerShell and restart Omni Tutor. The script checks both downloads against published SHA-256 hashes. Settings shows which engine is available.
- **Sessions** shows conversations for this run. Enable **Save conversation history** if you want encrypted local history restored next time.

## Install or build

The Windows x64 installer and portable ZIP are unsigned prerelease builds. For a source build, use Windows x64 and Node.js 24. Run `npm ci`, `npm test`, then `npm start`. Run `npm run build` for the installer and ZIP.

[Architecture](ARCHITECTURE.md) · [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Testing](TESTING.md) · [Attributions](ATTRIBUTIONS.md) · [Roadmap](ROADMAP.md)

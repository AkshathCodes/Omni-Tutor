# Omni Tutor

Omni Tutor is a Windows learning companion for electrical engineering and computer science. Click the top-center notch or press **Ctrl + Shift + Space** to open tutoring, screen capture, recent sessions, and settings. The notch shows activity at a glance and has three local accent options.

[Windows downloads](https://github.com/AkshathCodes/Omni-Tutor/releases)

## Sign in for ChatGPT reasoning

1. Click **Deep learning** on the notch dashboard, then **Continue with ChatGPT**.
2. In your browser, choose your ChatGPT workspace and allow plan usage. Return to Omni Tutor and select a reasoning model from your account.
3. Turn on **Use my ChatGPT plan for Deep learning**. When you ask a question, review it in the Windows prompt and choose **Send to ChatGPT**.

The integration uses your ChatGPT plan OAuth connection. No Platform API key is required. Model and usage availability depend on your account. After restarting, refresh the model list in Settings. Screenshots, microphone audio, and earlier conversation turns stay on your device. [Official plan usage guide](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)

## Study locally

- **Fast** uses your chosen local provider. The offline demo includes three sample lessons. If you have Ollama, select it in **Settings** and refresh the installed models.
- **Ask with a screenshot** opens Fast mode and its capture controls. Select the active study window or a display, then preview the frame. Choose a local vision model for screenshot questions.
- Use **Mic** to dictate a question and edit the local transcript before sending. **Speak responses** uses the installed Windows voice. **Stop** or **Esc** cancels an active turn.
- **Sessions** shows conversations for this run. Enable **Save conversation history** if you want encrypted local history restored next time.

## Install or build

The Windows x64 installer and portable ZIP are unsigned prerelease builds. For a source build, use Windows x64 and Node.js 24. Run `npm ci`, `npm test`, then `npm start`. Run `npm run build` for the installer and ZIP.

[Architecture](ARCHITECTURE.md) · [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Testing](TESTING.md) · [Attributions](ATTRIBUTIONS.md) · [Roadmap](ROADMAP.md)

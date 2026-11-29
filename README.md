# Omni Tutor

Omni Tutor is a Windows learning companion for electrical engineering and computer science.
The 0.2 build includes a study desk, a top-center notch with a built-in dashboard, three offline lessons, and adapters for
local Ollama and eligible ChatGPT plan usage.

## Install or build

[Windows downloads](https://github.com/AkshathCodes/Omni-Tutor/releases)

- On a Windows x64 system that permits the unsigned build, run
  `out/make/squirrel.windows/x64/OmniTutor-Setup.exe`, or extract the ZIP from
  `out/make/zip/win32/x64` and run `OmniTutor.exe`.
- For a source build, use Windows x64 with Node.js 24 and run `npm ci`, `npm test`,
  and `npm start`. Run `npm run build` to create the installer, ZIP, and unpackaged executable.
- Windows Application Control blocked execution during this development session. The build
  artifacts were produced, but installing and launching the application remain unverified.

## Use the tutor

1. Open **Tutor** and click a sample question to try the offline demo.
2. For a real local model, start Ollama, open **Settings**, select **Ollama · local**, and
   refresh the model list. **Fast** defaults to `qwen3.5:0.8b` and **Deep learning** to
   `qwen3.5:4b`. Choose another installed local model in either slot. A model must support
   vision to answer with an attached screenshot.
3. While a study window is active, use **Ctrl + Shift + Space** to open the dashboard on your current monitor.
   You can also click the collapsed notch. Select **Tutor**, then **Screen → Capture study window** to attach the selected surface to one
   question. Review or remove the screenshot before asking. Whole-display capture is a separate
   choice. Some accelerated or protected windows can return a blank frame.
4. **Mic** records a short question using the default Windows input. End recording and review
   the locally generated transcript before sending it. **Speak responses** uses the installed
   Windows voice. **Stop** or **Esc** cancels an active turn.
5. Choose **Settings → ChatGPT plan → Continue with ChatGPT** for official subscription-backed
   access. Complete browser consent, refresh the eligible model list, choose a model, enable
   **Allow ChatGPT requests**, then select **ChatGPT plan** as the provider. Refresh the model
   list after restarting. The app sends the current question, recent conversation context, and any
   attached screenshot only when you ask with this provider selected and permission enabled.
6. **Sessions** shows history for the current run. Enable local saving in **Settings** if you
   want it restored next time. The history screen offers per-session and bulk deletion.

Ollama is optional. The demo needs no model, API key, or account. ChatGPT account eligibility
and available usage are determined by OpenAI. No Platform API key or automatic paid fallback
is configured. [Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source)

See [Architecture](ARCHITECTURE.md), [Privacy](PRIVACY.md), [Testing](TESTING.md),
[Attributions](ATTRIBUTIONS.md), and [Roadmap](ROADMAP.md). The example configuration contains
settings only. The optional OpenAI DevKit bundled in this build is licensed for noncommercial use.

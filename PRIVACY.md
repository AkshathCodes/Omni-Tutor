# Privacy

Omni Tutor opens with an offline demo. It has no telemetry, Platform API key setup, automatic updates, or paid fallback.

## Screen and microphone

- Capture begins when you choose a study window or explicitly select a display. Screenshots stay in memory for at most two minutes. An attachment can be used for one local turn. Remove the preview or collapse the notch to clear it.
- **Point on desktop** rechecks the selected source before drawing a mark. Windows may prevent capture of some protected or accelerated surfaces.
- **Mic** records up to 30 seconds and passes audio to the installed Windows speech recognizer in memory. You can edit the resulting text. Stop, collapse, or close revokes the app microphone grant.

## Provider data

- The offline demo makes no model requests. Ollama runs as a separate local process at `127.0.0.1:11434`. The app checks for installed GGUF weights and rejects remote tags and aliases before dispatching a question. [Ollama cloud documentation](https://docs.ollama.com/cloud)
- ChatGPT sign-in opens the official browser OAuth flow. The flow exchanges authorization data with OpenAI and uses an opaque installation ID. The account identity and tokens are stored on this device. The app keeps the identity out of its renderer and omits the stored email from browser sign-in links.
- When you enable your plan for **Deep learning**, each question requires confirmation in a Windows dialog. The inference request sends the confirmed question text, fixed tutor instructions, the selected model and its reasoning setting with `store: false`. It contains no screenshots, microphone audio, earlier turns, or inherited SDK headers. Review the question before sending because details you type into it will be sent to OpenAI. [ChatGPT plan usage](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)
- **Disconnect** removes local tokens and attempts remote revocation. The SDK may retain an encrypted account registration and a separate random installation ID locally for reconnection. ChatGPT determines model eligibility and whether an approved request uses plan allowance or available credits.

## Local storage

On Windows, the default profile is `%LOCALAPPDATA%\Omni Tutor`. ChatGPT credentials and optional saved conversation history use Windows DPAPI. History saving is off by default. Turning it off rewrites the app's history file without the saved messages. **Sessions** can delete individual or all saved conversations. The app has no data sync or upload to GitHub.

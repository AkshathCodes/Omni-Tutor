# Privacy

Omni Tutor opens with an offline demo. It has no telemetry, Platform API key setup, automatic updates, or paid fallback.

## Screen and microphone

- Holding **Ctrl + Shift + Space** captures one frame of the active study window. You can also choose a study window or display manually for local tutoring. The preview expires after two minutes. Remove it or collapse the notch to clear it.
- Automatic desktop marks recheck the active window, screenshot pixels, and geometry. Windows may prevent capture of some protected or accelerated surfaces.
- Direct pointing commands can match a name through the captured window's local accessibility tree. A matching command needs no model request.
- **Mic** and the held shortcut record up to 30 seconds. Omni passes audio in memory to Whisper Tiny when installed, with the Windows speech recognizer available as a fallback. You can edit the resulting text. Releasing the shortcut stops its recording. Stop, collapse, or close revokes the app microphone grant.

## Provider data

- The offline demo makes no model requests. Ollama runs as a separate local process at `127.0.0.1:11434`. The app checks for installed GGUF weights and rejects remote tags and aliases before dispatching a question. [Ollama cloud documentation](https://docs.ollama.com/cloud)
- ChatGPT sign-in opens the official browser OAuth flow. The flow exchanges authorization data with OpenAI and uses an opaque installation ID. The account identity and tokens are stored on this device. The app keeps the identity out of its renderer and omits the stored email from browser sign-in links.
- Each ChatGPT turn requires confirmation in a Windows dialog. The request sends the approved question, fixed tutor instructions, and the chosen model with `store: false`. A hotkey turn adds exactly the approved active-window JPEG. Ordinary Deep learning questions send text only. Raw audio, earlier turns, window titles, and inherited SDK headers stay out of the inference request. [ChatGPT plan usage](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)
- **Disconnect** removes local tokens and attempts remote revocation. The SDK may retain an encrypted account registration and a separate random installation ID locally for reconnection. ChatGPT determines model eligibility and whether an approved request uses plan allowance or available credits.

## Local storage

On Windows, the default profile is `%LOCALAPPDATA%\Omni Tutor`. ChatGPT credentials and optional saved conversation history use Windows DPAPI. History saving is off by default. Turning it off rewrites the app's history file without the saved messages. **Sessions** can delete individual or all saved conversations. The app has no data sync or upload to GitHub.

# Privacy

Omni Tutor opens in the offline demo. The demo uses synthetic teaching examples and makes no
model requests. The app has no telemetry, subscription purchase flow, automatic updates, or paid
fallback.

## Screen and microphone

- The shortcut identifies a Windows window. Actual capture requires selecting **Capture study
  window** or a display and **Capture**. A successfully captured frame appears in the preview.
- A screenshot can attach to one question. The local preview expires after two minutes. Dismiss
  the companion or choose **Remove** to clear it earlier. **Point on desktop** is a separate
  action that rechecks the same source locally against the original frame before placing a mark.
- Screenshots are held in memory. The application requests protection for its own windows on
  supported Windows versions. Exclusions for other applications and region capture are pending.
- The microphone requires the **Mic** control. Each recording is capped at 30 seconds. Raw audio
  is sent only to the local Windows speech process in memory. The user can review the generated
  question before sending. **Stop**, dismissal or window close revokes app microphone access.

## Provider data

- Ollama requests are made to `127.0.0.1:11434`. The app checks model metadata for installed GGUF
  weights and rejects remote tags and aliases before sending questions. The loopback server still
  runs as a separate process. [Ollama local and cloud modes](https://docs.ollama.com/cloud)
- Selecting ChatGPT plan and enabling **Allow ChatGPT requests** lets a submitted turn send the
  question, recent text context, and an attached screenshot to OpenAI. The app uses the OAuth
  workspace the user approves and requests `store: false`. Model and plan availability come from
  OpenAI, including any available credits. A quota or connection error is surfaced without routing
  to another provider. [OpenAI plan usage and limitations](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)
- ChatGPT tokens are protected by Windows DPAPI through Electron safeStorage and kept outside
  the renderer. **Disconnect** removes local tokens and attempts authorization revocation.
  Manage remote grants and allowances through the ChatGPT account.

## Local storage

Conversation saving is off on first launch. When enabled, the app stores conversation text and
preferences in the Windows Electron user-data folder, typically
`%APPDATA%\Omni Tutor\tutor.json`. That file contains ordinary local text, settings and no
provider tokens. A separate `chatgpt` subfolder holds the encrypted connection. Turning off history
rewrites the app's history file without saved conversations. **Sessions** can delete current or
archived conversations. Windows or external backups may hold older file versions.

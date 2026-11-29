import { app, safeStorage, shell } from "electron";
import path from "node:path";
import type { ChatGPTClient, ChatGPTModel, SessionState } from "../../vendor/siwc-local/dist/index.js" with { "resolution-mode": "import" };
import { isReasoningModel, lessonPrompt, type Message } from "./contracts";

const allowed = "https://auth.openai.com";
type AccountAction = "connect" | "cancel" | "disconnect" | "usage" | "models";
const noAccount: SessionState = { status: "disconnected", sharing: false };

export class ChatGPTConnection {
  state: SessionState = noAccount;
  models: ChatGPTModel[] = [];
  private loading?: Promise<ChatGPTClient>;

  constructor(private readonly onState: () => void) {}

  private client(): Promise<ChatGPTClient> {
    this.loading ??= import("../../vendor/siwc-local/dist/index.js").then(sdk => {
      const client = sdk.createChatGPT({
        appName: "Omni Tutor",
        appId: "omni-tutor",
        redirectPort: 0,
        sendHostId: true,
        storageDir: path.join(app.getPath("userData"), "chatgpt"),
        credentialEncryption: {
          id: "omni-tutor-windows-dpapi-v1",
          isAvailable: () => process.platform === "win32" && safeStorage.isEncryptionAvailable(),
          encrypt: value => safeStorage.encryptString(value),
          decrypt: value => safeStorage.decryptString(Buffer.from(value)),
        },
        openBrowser: async url => {
          const target = new URL(url);
          if (target.origin !== allowed || target.username || target.password) {
            throw Error("Unexpected ChatGPT sign-in destination.");
          }
          await shell.openExternal(target.href);
        },
      });
      client.subscribe(update => {
        this.state = update;
        if (update.status !== "connected" || !update.sharing) this.models = [];
        this.onState();
      });
      return client;
    }).catch(error => {
      this.loading = undefined;
      throw error;
    });
    return this.loading;
  }

  async hydrate(): Promise<void> {
    const client = await this.client();
    this.state = await client.getSession();
    this.onState();
  }

  async action(action: AccountAction): Promise<void> {
    const client = await this.client();
    switch (action) {
      case "connect":
        await client.signIn({ reconsent: true });
        break;
      case "cancel":
        client.cancelSignIn();
        break;
      case "disconnect":
        await client.disconnect();
        break;
      case "usage":
        await shell.openExternal("https://chatgpt.com/settings/usage");
        break;
      case "models":
        this.models = (await client.listModels({ signal: AbortSignal.timeout(20000) }))
          .filter(model => isReasoningModel(model.slug));
        break;
    }
    this.onState();
  }

  async stream(input: {
    model: string; question: Message;
    signal: AbortSignal; emit: (text: string) => void;
  }): Promise<void> {
    if (this.state.status !== "connected" || !this.state.sharing) {
      throw Error("Connect an eligible ChatGPT plan in Settings before asking.");
    }
    const client = await this.client();
    await client.streamResponse({
      model: input.model,
      input: [input.question],
      reasoningEffort: "medium",
      instructions: lessonPrompt("deep"),
      signal: input.signal,
      onDelta: input.emit,
    });
  }
}

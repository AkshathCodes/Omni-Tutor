import { app, safeStorage, shell } from "electron";
import path from "node:path";
import type { ChatGPTClient, ChatGPTModel, SessionState } from "../../vendor/siwc-local/dist/index.js" with { "resolution-mode": "import" };
import { isReasoningModel, lessonPrompt, object, type Message } from "./contracts";
import { flowInstructions, flowSchema, isStudyRequest, readFlowAnswer, readStudySteps, sketchColors, sketchShapes,
  StudyStream, type FlowDiagram, type StudyStep } from "./study";

const allowed = "https://auth.openai.com";
type AccountAction = "connect" | "cancel" | "disconnect" | "usage" | "models";
const noAccount: SessionState = { status: "disconnected", sharing: false };
const markSchema = { anyOf: [{ type: "null" }, {
        type: "object", additionalProperties: false,
        required: ["type", "x", "y", "width", "height", "label", "confidence"],
        properties: {
          type: { type: "string", enum: ["pointer", "box", "circle", "underline", "arrow"] },
          x: { type: "number" }, y: { type: "number" },
          width: { type: "number" }, height: { type: "number" },
          label: { type: "string" }, confidence: { type: "number" },
        },
}] } as const;
const screenFormat = {
  type: "json_schema", name: "screen_tutoring", strict: true,
  schema: { type: "object", additionalProperties: false, required: ["answer", "mark"],
    properties: { answer: { type: "string" }, mark: markSchema } },
} as const;
const flowFormat = { type: "json_schema", name: "desktop_flowchart", strict: true, schema: flowSchema } as const;
const studyFormat = {
  type: "json_schema", name: "screen_study", strict: true,
  schema: { type: "object", additionalProperties: false, required: ["steps"],
    properties: { steps: { type: "array", items: { type: "object", additionalProperties: false,
      required: ["title", "explanation", "narration", "mark", "diagram"],
      properties: { title: { type: "string" }, explanation: { type: "string" },
        narration: { type: "string" }, mark: markSchema, diagram: { anyOf: [{ type: "null" }, {
          type: "object", additionalProperties: false, required: ["kind", "title", "labels"],
          properties: { kind: { type: "string", enum: ["flow", "pressure-depth"] },
            title: { type: "string" }, labels: { type: "array", items: { type: "string" } } },
        }, {
          type: "object", additionalProperties: false, required: ["kind", "title", "items"],
          properties: { kind: { type: "string", enum: ["sketch"] }, title: { type: "string" },
            items: { type: "array", items: { type: "object", additionalProperties: false,
              required: ["shape", "color", "x", "y", "toX", "toY", "text"],
              properties: { shape: { type: "string", enum: sketchShapes }, color: { type: "string", enum: sketchColors },
                x: { type: "number" }, y: { type: "number" }, toX: { type: "number" }, toY: { type: "number" },
                text: { type: "string" } } } } },
        }] } },
    } } } },
} as const;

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
      signal: AbortSignal; emit: (text: string) => void; flow?: (diagram: FlowDiagram) => void;
    screen?: { jpeg: string; size?: { width: number; height: number }; propose: (mark: unknown) => void;
      onStudyStep?: (step: StudyStep) => void };
  }): Promise<void> {
    if (this.state.status !== "connected" || !this.state.sharing) {
      throw Error("Connect an eligible ChatGPT plan in Settings before asking.");
    }
    const client = await this.client();
    const screen = input.screen;
    const incoming = screen?.onStudyStep ? new StudyStream(screen.onStudyStep) : undefined;
    const guided = !!incoming;
    let screenOutput = "";
    let screenAnswerLength = 0;
    let screenAnswerClosed = false;
    const format = input.flow ? flowFormat : guided ? studyFormat : screenFormat;
    const result = await client.streamResponse({
      model: input.model,
      input: [input.question],
      reasoningEffort: !input.flow && !screen && isStudyRequest(input.question.content) ? "medium" : "low",
      instructions: lessonPrompt() + (input.flow ? " " + flowInstructions : screen ?
        (guided
          ? " Give 2–6 short steps, one idea each. Identify the requested problem, givens, and unknown. Start with intuition, explain why the law applies, show the equation and substitutions with units, then check the result. If a hint is requested, stop before the solution. Give each step a short title, written explanation, and narration of at most 40 spoken words. Spell out equations, symbols, units, and exponents naturally in narration. Ground each mark in the visible part of the current step. Include a useful prediction or a check for understanding when appropriate. "
            + "Give each step one visual when it helps: mark one exact visible feature (diagram null), or draw a separate illustration (mark null). Use flow for two to four ordered ideas. Use pressure-depth for constant-density static fluid with depth increasing down and pressure right; its first two labels are the depth and pressure axes. For concepts with physical shapes, forces, or spatial relationships, use sketch with up to twelve shapes. Use coordinates 0 to 1 from the top-left, x/y to toX/toY for arrow tips and opposite corners of boxes and ellipses. A text shape uses x/y as its baseline; pass empty text on other shapes and add text shapes for labels. Use consistent colors for related parts. Keep the first step brief and immediately useful. In narration, use short conversational sentences, say symbols and units in words, and write natural phrases rather than reading equations or the title aloud. Use plain text in explanations. "
          : " Use the supplied answer and mark fields. ") +
        "Use null unless a mark helps answer the question and the target is clearly visible. " +
        "A mark uses normalized coordinates, confidence from 0 to 1, and a single-line label up to 80 characters. " +
        "Use the target’s displayed text as the mark label when available. Place circles and boxes around the whole target and underlines just below it." +
        (screen.size ? ` The full screenshot is ${screen.size.width} × ${screen.size.height} pixels.` : "") : ""),
      ...(screen ? { attachment: { jpeg: "data:image/jpeg;base64," + screen.jpeg, format } }
        : input.flow ? { format } : {}),
      signal: input.signal,
      onDelta: input.flow ? undefined : incoming ? delta => incoming.push(delta) : screen ? delta => {
        if (screenAnswerClosed) return;
        screenOutput += delta;
        if (screenOutput.length > 36_000) throw Error("The screen explanation exceeded its size limit.");
        const leading = /^\s*\{\s*"answer"\s*:\s*"((?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*)(")?/.exec(screenOutput);
        if (!leading) return;
        screenAnswerClosed = !!leading[2];
        const answer = (JSON.parse('"' + leading[1] + '"') as string).replace(/[\uD800-\uDBFF]$/, "");
        if (answer.length > screenAnswerLength) input.emit(answer.slice(screenAnswerLength));
        screenAnswerLength = answer.length;
      } : input.emit,
    });
    if (screen || input.flow) {
      let output: unknown;
      try { output = JSON.parse(result.text); }
      catch { throw Error("ChatGPT returned an unreadable screen explanation."); }
      if (input.flow) {
        const { diagram, answer } = readFlowAnswer(output);
        input.flow(diagram);
        input.emit(answer);
        return;
      }
      if (incoming) {
        incoming.complete(readStudySteps(object(output).steps));
        return;
      }
      const { answer, mark } = object(output);
      if (typeof answer !== "string" || !answer.trim()) throw Error("ChatGPT returned no screen explanation.");
      if (answer.length > screenAnswerLength) input.emit(answer.slice(screenAnswerLength));
      screen?.propose(mark);
    }
  }
}

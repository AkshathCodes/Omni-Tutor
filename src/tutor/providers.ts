import { setTimeout as delay } from "node:timers/promises";
import { isModel, object, lessonPrompt, type Frame, type Message } from "./contracts";
import { drawingInstructions, drawingSchema, drawingStepsSchema, DrawingStream, isStudyRequest, readDrawingAnswer,
  readDrawingSteps, type DrawingTurn } from "./study";

const ollama = "http://127.0.0.1:11434";
type Turn = {
  model: string;
  messages: Message[];
  image?: string;
  frame?: Frame;
  signal: AbortSignal;
  emit: (text: string) => void;
  mark?: (input: unknown) => void;
  drawing?: DrawingTurn;
};

const markTool = {
  type: "function",
  function: {
    name: "mark_region",
    description: "Highlight one confirmed visible region on the supplied screenshot.",
    parameters: {
      type: "object",
      required: ["type", "x", "y", "width", "height", "confidence", "label"],
      properties: {
        type: { type: "string", enum: ["pointer", "box", "circle", "underline", "arrow"] },
        x: { type: "number" }, y: { type: "number" },
        width: { type: "number" }, height: { type: "number" },
        confidence: { type: "number" }, label: { type: "string" },
      },
    },
  },
};

export function localModelCapabilities(metadata: unknown): string[] | null {
  const { modelfile, capabilities, remote_model, remote_host, details, model_info } = object(metadata);
  if (remote_model || remote_host || typeof modelfile !== "string" ||
      !/^FROM\s+(?:[A-Za-z]:[\\/]|\/)[^\r\n]*[\\/]blobs[\\/]sha256-[a-f0-9]{64}\s*$/im.test(modelfile) ||
      object(details).format !== "gguf" || typeof object(model_info)["general.architecture"] !== "string" ||
      !Array.isArray(capabilities) || !capabilities.includes("completion")) return null;
  return capabilities.filter((item): item is string => typeof item === "string");
}

async function checkLocalModel(model: string, signal: AbortSignal, request = fetch): Promise<string[]> {
  if (!isModel(model) || /(?:[:/-])cloud(?:$|[-:])/i.test(model)) {
    throw Error("Choose an installed local Ollama model. Cloud models are unavailable here.");
  }
  const response = await request(ollama + "/api/show", {
    method: "POST", redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
    headers: { "content-type": "application/json" }, body: JSON.stringify({ model }),
  }).catch(error => {
    signal.throwIfAborted();
    throw Error("Ollama is unreachable. Start the Ollama desktop app and try again.", { cause: error });
  });
  if (!response.ok) throw Error("That Ollama model is missing or unavailable. Choose an installed model.");
  const capabilities = localModelCapabilities(await response.json());
  if (!capabilities) throw Error("Ollama could not verify this model runs locally.");
  return capabilities;
}

export async function listModels(request = fetch): Promise<string[]> {
  const response = await request(ollama + "/api/tags", {
    redirect: "error", signal: AbortSignal.timeout(2500),
  });
  if (!response.ok) throw Error("Ollama did not return its model list.");
  const data = await response.json() as { models?: { name?: string }[] };
  const names = (data.models ?? []).map(model => model.name).filter(isModel).slice(0, 64);
  const signal = AbortSignal.timeout(5000);
  const verified = await Promise.allSettled(names.map(model => checkLocalModel(model, signal, request)));
  return names.filter((_model, index) => verified[index].status === "fulfilled");
}

export async function streamOllama(turn: Turn, request = fetch): Promise<void> {
  turn.signal.throwIfAborted();
  if (!isModel(turn.model) || turn.messages.at(-1)?.role !== "user") throw Error("Choose a model and ask a question.");
  if (turn.drawing?.useScreen && !turn.image) throw Error("Capture the study window before drawing its contents.");
  const capabilities = await checkLocalModel(turn.model, turn.signal, request);
  if (turn.image && !capabilities.includes("vision")) {
    throw Error("This Ollama model does not accept screenshots. Use a local vision model or remove the attachment.");
  }
  const messages: { role: string; content: string; images?: string[] }[] = [
    { role: "system", content: lessonPrompt(!!(!turn.drawing && turn.mark && turn.frame && turn.image)) +
      (turn.drawing ? drawingInstructions(turn.drawing, !!turn.drawing.step) : "") },
    ...turn.messages.map(message => ({ ...message })),
  ];
  if (turn.image) messages.at(-1)!.images = [turn.image];
  const response = await request(ollama + "/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    redirect: "error",
    signal: turn.signal,
    body: JSON.stringify({
      model: turn.model, messages, stream: true,
      ...(turn.model.toLowerCase().startsWith("qwen3.5:") ? { think: false } : {}),
      ...(turn.drawing ? { format: turn.drawing.step ? drawingStepsSchema(turn.drawing) : drawingSchema(turn.drawing) } :
        turn.image && turn.frame && turn.mark && capabilities.includes("tools") ? { tools: [markTool] } : {}),
      options: { num_predict: turn.drawing ? (turn.drawing.kind === "flow" ? (turn.drawing.step ? 900 : 320)
        : turn.drawing.step ? 2000 : 800) : isStudyRequest(turn.messages.at(-1)!.content) ? 1000 : 512 },
    }),
  }).catch(error => {
    turn.signal.throwIfAborted();
    throw Error("Ollama is unreachable. Start the Ollama desktop app and try again.", { cause: error });
  });

  if (response.status === 404) throw Error("That Ollama model is missing. Choose an installed model.");
  if (!response.ok || !response.body) throw Error("Ollama rejected the request (HTTP " + response.status + ").");

  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  let pending = "";
  let visual = "";
  const drawingStream = turn.drawing?.step
    ? new DrawingStream(turn.drawing, step => turn.drawing!.step!(step.diagram, step.narration)) : undefined;
  let done = false;
  function readLine(line: string): void {
    if (!line.trim()) return;
    turn.signal.throwIfAborted();
    const event = JSON.parse(line) as {
      done?: boolean; error?: string; message?: {
        content?: string; tool_calls?: { function?: { name?: string; arguments?: object } }[];
      };
    };
    if (event.error) throw Error("Ollama returned a generation error.");
    if (typeof event.message?.content === "string") {
      if (turn.drawing) {
        visual += event.message.content;
        if (visual.length > 8000) throw Error("The drawing response exceeded its size limit.");
        drawingStream?.push(event.message.content);
      } else turn.emit(event.message.content);
    }
    for (const call of event.message?.tool_calls ?? []) {
      if (call.function?.name === "mark_region" && turn.frame && call.function.arguments) {
        turn.mark?.({ ...call.function.arguments, frameId: turn.frame.id });
      }
    }
    done ||= event.done === true;
  }

  try {
    while (!done) {
      const chunk = await reader.read();
      if (chunk.done) {
        readLine(pending + decoder.decode());
        break;
      }
      pending += decoder.decode(chunk.value, { stream: true });
      const lines = pending.split("\n");
      pending = lines.pop()!;
      for (const line of lines) readLine(line);
      if (pending.length > 1_000_000) throw Error("Ollama returned an oversized stream event.");
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (!done) throw Error("Ollama's response ended before completion. Try again.");
  if (turn.drawing) {
    let output: unknown;
    try { output = JSON.parse(visual); }
    catch { throw Error("Ollama did not return a readable desktop drawing."); }
    if (drawingStream) {
      if (object(output).diagram !== undefined) {
        const { diagram, answer } = readDrawingAnswer(output, turn.drawing!);
        turn.drawing!.step!(diagram, answer);
      } else drawingStream.complete(readDrawingSteps(output, turn.drawing!));
      return;
    }
    const { diagram, answer } = readDrawingAnswer(output, turn.drawing);
    if (turn.drawing.step) turn.drawing.step(diagram, answer);
    else {
      if (diagram) turn.drawing.show(diagram);
      turn.emit(answer);
    }
  }
}

const demoLessons = {
  vectors: {
    flow: [
      "Use sine for the component opposite the marked angle. The angle in this diagram is measured from the horizontal. ",
      "The horizontal component touches the angle, so Fₓ = F cos θ. The vertical component is opposite the angle, so Fᵧ = F sin θ. ",
      "Check the limiting case. When θ = 0°, the force is horizontal and Fᵧ = 0, which matches sin 0°.",
    ],
    region: { x: .32, y: .50, width: .23, height: .20, label: "Angle measured from horizontal" },
  },
  branch: {
    flow: [
      "BRzp branches when the last condition code is zero or positive. BRp branches only when it is positive. ",
      "If you are testing x ≥ 0, the zero case belongs on the taken path. ",
      "Try tracing x = 0 first. The arithmetic result sets Z, which BRzp checks and BRp ignores.",
    ],
    region: null,
  },
  recursion: {
    flow: [
      "A recursive call gets its own stack frame. Its local variables and return address remain separate from the caller's. ",
      "Trace the descent to the base case, then work backward one return at a time. ",
      "For sum(2) = 2 + sum(1), sum(1) must finish before the first frame can add 2.",
    ],
    region: null,
  },
};
export const sampleFrame: Frame = {
  id: "demo-vector", capturedAt: 0, size: { width: 1000, height: 550 },
};

export async function streamDemo(turn: Turn): Promise<void> {
  const question = turn.messages.at(-1)?.content ?? "";
  const lesson = /\b(sine|cosine|force|component|angle|vector)\b/i.test(question) ? demoLessons.vectors
    : /\b(branch|condition|brzp|brp|lc-3)\b/i.test(question) ? demoLessons.branch
    : /\b(recurs\w*|stack frame)\b/i.test(question) ? demoLessons.recursion : undefined;
  if (!lesson) {
    turn.emit("This offline demo has three sample lessons. Try the force diagram, an LC-3 branch, or a recursion trace. For a new question, switch to Ollama.");
    return;
  }
  for (const [index, paragraph] of lesson.flow.entries()) {
    await delay(index ? 380 : 170, undefined, { signal: turn.signal });
    if (index === 0 && lesson.region && !turn.image) {
      turn.mark?.({ type: "circle", frameId: sampleFrame.id, confidence: 1, ...lesson.region });
    }
    turn.emit(paragraph);
  }
}

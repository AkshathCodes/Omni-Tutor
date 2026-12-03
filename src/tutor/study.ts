import { object } from "./contracts";

export const sketchShapes = ["arrow", "line", "box", "ellipse", "text"] as const;
export const sketchColors = ["cyan", "blue", "amber", "violet", "white"] as const;
type SketchItem = { shape: typeof sketchShapes[number]; color: typeof sketchColors[number];
  x: number; y: number; toX: number; toY: number; text: string };
export type StudyDiagram = { kind: "flow" | "pressure-depth"; title: string; labels: string[] } |
  { kind: "sketch"; title: string; items: SketchItem[] };
export type StudyStep = { title: string; explanation: string; narration: string; mark: unknown; diagram?: StudyDiagram };
export type FlowDiagram = Extract<StudyDiagram, { labels: string[] }> & { kind: "flow" };

export function isFlowRequest(text: string): boolean {
  return /\bflow[ -]?chart\b/i.test(text) &&
    /\b(?:draw|make|create|show|build|visualize|sketch|generate)\b/i.test(text) &&
    !/\b(?:mermaid|ascii|plantuml|graphviz)\b/i.test(text);
}

export const flowSchema = {
  type: "object", additionalProperties: false, required: ["diagram", "answer"],
  properties: { diagram: {
    type: "object", additionalProperties: false, required: ["kind", "title", "labels"],
    properties: { kind: { type: "string", enum: ["flow"] }, title: { type: "string" },
      labels: { type: "array", items: { type: "string" } } },
  }, answer: { type: "string" } },
} as const;

export const flowInstructions = "Create one on-screen flowchart of the actual requested process. Provide a short title " +
  "and two to four ordered node labels, at most 36 characters each. Give a concise, spoken-friendly explanation " +
  "in the answer field. Leave the chart itself out of the answer. Do not use Markdown, ASCII art, or Mermaid.";

export function readFlowAnswer(value: unknown): { diagram: FlowDiagram; answer: string } {
  const { diagram, answer } = object(value);
  const visual = readDiagram(diagram);
  if (visual?.kind !== "flow" || typeof answer !== "string" || !answer.trim() || answer.length > 1400) {
    throw Error("The model did not return a usable desktop flowchart.");
  }
  return { diagram: { ...visual, kind: "flow" }, answer: answer.trim() };
}

export function isStudyRequest(text: string): boolean {
  return /\b(?:walk me through|teach me|step[- ]by[- ]step|one step at a time|dissect|(?:detailed|visual) model|(?:draw|show me) (?:an? |the )?(?:diagram|sketch|illustration))\b/i.test(text);
}

export function readStudySteps(value: unknown): StudyStep[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > 6) throw Error("The lesson needs two to six steps.");
  return value.map(readStudyStep);
}

function readStudyStep(step: unknown): StudyStep {
  const { title, explanation, narration, mark, diagram } = object(step);
  if (typeof title !== "string" || !title.trim() || title.length > 80 || /[\r\n]/.test(title) ||
      typeof explanation !== "string" || !explanation.trim() || explanation.length > 1400 ||
      typeof narration !== "string" || !narration.trim() || narration.length > 550) {
    throw Error("ChatGPT returned an unreadable lesson step.");
  }
  const visual = readDiagram(diagram);
  return { title: title.trim(), explanation: explanation.trim(), narration: narration.trim(), mark,
    ...(visual ? { diagram: visual } : {}) };
}

function readDiagram(value: unknown): StudyDiagram | undefined {
  const { kind, title, labels, items } = object(value);
  if (typeof title !== "string" || !title.trim() || title.length > 60) return;
  if ((kind === "flow" || kind === "pressure-depth") && Array.isArray(labels) && labels.length >= 2 &&
      labels.length <= 4 && labels.every(label => typeof label === "string" && label.trim() && label.length <= 36)) {
    return { kind, title, labels };
  }
  if (kind !== "sketch" || !Array.isArray(items) || !items.length || items.length > 12) return;
  const sketch: SketchItem[] = [];
  for (const item of items) {
    const { shape, color, x, y, toX, toY, text } = object(item);
    const validShape = sketchShapes.find(name => name === shape);
    const validColor = sketchColors.find(name => name === color);
    const unit = (n: unknown): n is number => typeof n === "number" && n >= 0 && n <= 1;
    if (!validShape || !validColor || !unit(x) || !unit(y) || !unit(toX) || !unit(toY) ||
        typeof text !== "string" || text.length > 32) return;
    if ((shape === "box" || shape === "ellipse") && (toX <= x || toY <= y)) return;
    sketch.push({ shape: validShape, color: validColor, x, y, toX, toY, text });
  }
  return { kind, title, items: sketch };
}

export class StudyStream {
  private buffer = "";
  private inArray = false;
  private count = 0;

  constructor(private readonly show: (step: StudyStep) => void) {}

  push(chunk: string): void {
    this.buffer += chunk;
    if (this.buffer.length > 30_000) throw Error("The guided lesson exceeded its size limit.");
    if (!this.inArray) {
      const prefix = /^\s*\{\s*"steps"\s*:\s*\[/.exec(this.buffer);
      if (!prefix) return;
      this.buffer = this.buffer.slice(prefix[0].length);
      this.inArray = true;
    }
    this.buffer = this.buffer.trimStart().replace(/^,\s*/, "");
    while (this.buffer.trimStart().startsWith("{")) {
      let depth = 0, quoted = false, escaped = false, end = -1;
      for (let i = 0; i < this.buffer.length; i++) {
        const char = this.buffer[i];
        if (quoted) {
          if (escaped) escaped = false;
          else if (char === "\\") escaped = true;
          else if (char === '"') quoted = false;
        } else if (char === '"') quoted = true;
        else if (char === "{") depth++;
        else if (char === "}" && --depth === 0) { end = i + 1; break; }
      }
      if (end < 0) return;
      if (++this.count > 6) throw Error("The guided lesson exceeded six steps.");
      this.show(readStudyStep(JSON.parse(this.buffer.slice(0, end))));
      this.buffer = this.buffer.slice(end).trimStart();
      if (this.buffer.startsWith(",")) this.buffer = this.buffer.slice(1);
      else break;
    }
  }

  complete(steps: StudyStep[]): void {
    if (steps.length !== this.count) throw Error("The guided lesson stream was incomplete.");
  }
}

export class StudyFeed {
  private readonly pending: StudyStep[] = [];
  private wake?: () => void;
  private ended = false;
  private failure: unknown;

  push(step: StudyStep): void {
    if (this.ended) return;
    this.pending.push(step);
    this.wake?.();
  }

  finish(error?: unknown): void {
    if (this.ended) return;
    this.ended = true;
    this.failure = error;
    this.wake?.();
  }

  async next(): Promise<StudyStep | undefined> {
    while (!this.pending.length && !this.ended) await new Promise<void>(resolve => { this.wake = resolve; });
    this.wake = undefined;
    if (this.pending.length) return this.pending.shift();
    if (this.failure) throw this.failure;
    return undefined;
  }
}

export async function presentStudy(
  feed: StudyFeed, signal: AbortSignal,
  show: (step: StudyStep, index: number) => Promise<void>,
  waitForNext: () => Promise<void>,
): Promise<void> {
  let step = await feed.next();
  for (let index = 0; step; index++) {
    signal.throwIfAborted();
    await show(step, index);
    signal.throwIfAborted();
    step = await feed.next();
    if (step) await waitForNext();
  }
}

import { object } from "./contracts";

export const solids = ["cube", "sphere", "cylinder", "cone", "pyramid"] as const;
export const sketchShapes = ["arrow", "line", "box", "ellipse", "text", "resistor", "capacitor", "curved-arrow", "wave", ...solids] as const;
export const sketchColors = ["cyan", "blue", "amber", "violet", "white"] as const;
type SketchItem = { shape: typeof sketchShapes[number]; color: typeof sketchColors[number];
  x: number; y: number; toX: number; toY: number; text: string };
export type StudyDiagram = { kind: "flow" | "pressure-depth"; title: string; labels: string[] } |
  { kind: "sketch"; title: string; items: SketchItem[] };
export type StudyStep = { title: string; explanation: string; narration: string; mark: unknown; diagram?: StudyDiagram };
export type DrawingRequest = { kind: "flow" | "sketch"; useScreen: boolean; automatic?: boolean };

// Use the same structured turn for classification and teaching. Unfamiliar
// science topics can still get illustrations without a separate model call.
export function teachingVisual(text: string, attached: boolean, hotkey = false): DrawingRequest | null {
  if (/\b(?:text only|no (?:drawings?|diagrams?|visuals?)|without (?:a |any )?(?:diagram|drawing|visuals?)|just the answer|ascii|mermaid|plantuml|graphviz|do not draw|don't draw)\b/i.test(text)) return null;
  const explicit = drawingRequest(text);
  if (explicit) return explicit;
  const spatial = /\b(?:3[- ]?d|three[- ]dimensional)\b/i.test(text);
  const science = /\b(?:physics|chemistry|biology|astronomy|geology|thermodynamics|mechanics|pressure|energy|velocity|acceleration|momentum|gravity|gravitational|friction|buoyancy|forces?|torque|inertia|mass|entropy|temperature|heat|fields?|waves?|frequency|amplitude|optics|refraction|diffraction|photons?|electrons?|atoms?|molecules?|ions?|bonds?|reactions?|osmosis|diffusion|photosynthesis|mitosis|dna|cells?|orbits?|planets?|circuits?|voltage|resistance|resistors?|capacitance|capacitors?|inductors?|magnetic|electric|electromagnetic|vectors?|derivatives?|integrals?)\b/i.test(text);
  if (/^(?:circle|point to|highlight|underline|locate|click|open|write|translate)\b/i.test(text)) return null;
  if (!spatial && !science && !/\b(?:explain|teach|what is|what's|why|how (?:do|does|is|can)|describe|walk me through)\b/i.test(text)) return null;
  const reference = /\b(?:this|that|these|those|here|screen|slide|figure|pictured|shown|visible|looking at|you see|above|below)\b/i.test(text);
  const useScreen = reference || (attached && (!hotkey || (!spatial && !science)));
  if (spatial || science) return { kind: "sketch", useScreen };
  if (useScreen && (isStudyRequest(text) || /\b(?:screen|window|button|click|menu|icon|tab|toolbar)\b/i.test(text))) return null;
  return { kind: "sketch", useScreen, automatic: true };
}
export type DrawingTurn = DrawingRequest & { show: (diagram: StudyDiagram) => void;
  step?: (diagram: StudyDiagram | null, narration: string) => void };
export type DrawingStep = { diagram: StudyDiagram | null; narration: string };

export function drawingRequest(text: string): DrawingRequest | null {
  const question = text.replace(/’/g, "'")
    .replace(/\bdrawflow(?=[\s-]*chart\b)/gi, "draw flow")
    .replace(/\bcreative (?=(?:flow[ -]?chart|visuals?|diagram|sketch|illustration)\b)/gi, "create a ");
  if (/\b(?:mermaid|ascii|plantuml|graphviz)\b/i.test(question) ||
      !/\b(?:draw|make|create|show|build|visualize|sketch|generate)\b/i.test(question)) return null;
  const subject = question.replace(/\b(?:going on|happening) (?:on )?(?:my|the|this) screen\b/gi, "happening here")
    .replace(/\bon (?:my|the|this) screen\b/gi, "here");
  const useScreen = /\bwhat(?:'s| is) (?:shown|here|(?:happening|going on)(?=\s+here\b|[.!?\s]*$))/i.test(subject) ||
    /\bwhat (?:i(?:'m| am) (?:seeing|looking at)|you see)\b/i.test(subject) ||
    /\b(?:this|the) (?:code|diagram|process|content|problem) (?:you see|here)\b/i.test(subject) ||
    /\b(?:flow[ -]?chart|diagram|sketch|visuals?)\s+(?:and\s+)?(?:explain|show)\s+how this works\b/i.test(subject) ||
    /\b(?:of|from|based on|for) (?:this|that) (?:function|method|code|circuit|diagram|process|workflow|problem)\b/i.test(subject) ||
    /\b(?:the|this|that) (?:function|method|code|circuit|diagram|process|workflow|problem)\b.*\bon (?:my|the|this) screen\b/i.test(question) ||
    /\b(?:from|based on|of|for|sketch|draw|visualize) (?:this|that)(?: (?:code|diagram|process|content|problem))?(?=(?:\s+here)?[.!?\s]*$)/i.test(subject) ||
    /\b(?:from|based on|in|of) (?:this|my|current|the current) (?:screen|screenshot|window|page)\b/i.test(subject);
  if (/\bflow[ -]?chart\b/i.test(question) || (useScreen && /\b(?:draw|sketch|visualize)\b.*\b(?:workflow|process)\b/i.test(question))) {
    return { kind: "flow", useScreen };
  }
  return /\b(?:draw|sketch|visualize|diagram|illustration|whiteboard|visuals)\b|\ba visual\b/i.test(question)
    ? { kind: "sketch", useScreen } : null;
}

const labeledDiagramSchema = (kind: readonly string[]) => ({
  type: "object", additionalProperties: false, required: ["kind", "title", "labels"],
  properties: { kind: { type: "string", enum: kind }, title: { type: "string" },
    labels: { type: "array", items: { type: "string" } } },
}) as const;

const sketchDiagramSchema = {
  type: "object", additionalProperties: false, required: ["kind", "title", "items"],
  properties: { kind: { type: "string", enum: ["sketch"] }, title: { type: "string" },
    items: { type: "array", items: { type: "object", additionalProperties: false,
      required: ["shape", "color", "x", "y", "toX", "toY", "text"],
      properties: { shape: { type: "string", enum: sketchShapes }, color: { type: "string", enum: sketchColors },
        x: { type: "number" }, y: { type: "number" }, toX: { type: "number" }, toY: { type: "number" },
        text: { type: "string" } } } } },
} as const;

export const studyDiagramSchema = { anyOf: [{ type: "null" }, labeledDiagramSchema(["flow", "pressure-depth"]), sketchDiagramSchema] } as const;

export function drawingSchema(request: DrawingRequest) {
  const diagram = request.kind === "flow" ? labeledDiagramSchema(["flow"]) : sketchDiagramSchema;
  return { type: "object", additionalProperties: false, required: ["diagram", "answer"],
    properties: { diagram: request.useScreen || request.automatic ? { anyOf: [{ type: "null" }, diagram] } : diagram,
      answer: { type: "string" } } } as const;
}

export function drawingStepsSchema(request: DrawingRequest) {
  const diagram = request.kind === "flow" ? labeledDiagramSchema(["flow"]) : sketchDiagramSchema;
  return { type: "object", additionalProperties: false, required: ["steps"], properties: {
    steps: { type: "array", minItems: 1, maxItems: 6, items: { type: "object", additionalProperties: false,
      required: ["diagram", "narration"], properties: {
        diagram: request.useScreen || request.automatic ? { anyOf: [{ type: "null" }, diagram] } : diagram,
        narration: { type: "string" },
      } } },
  } } as const;
}

export function readDrawingSteps(value: unknown, request: DrawingRequest): DrawingStep[] {
  const { steps } = object(value);
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > 6) throw Error("The drawing needs one to six steps.");
  return steps.map(value => {
    const { diagram, narration } = object(value);
    const visual = readDiagram(diagram);
    if ((visual?.kind !== request.kind && !(diagram === null && (request.useScreen || request.automatic))) ||
        typeof narration !== "string" || !narration.trim() || narration.length > 550) {
      throw Error("The model did not return a usable drawing step.");
    }
    return { diagram: visual ?? null, narration: narration.trim() };
  });
}

export class DrawingStream {
  private buffer = "";
  private inArray = false;
  private count = 0;
  constructor(private readonly request: DrawingRequest, private readonly show: (step: DrawingStep) => void) {}

  push(chunk: string): void {
    this.buffer += chunk;
    if (this.buffer.length > 30_000) throw Error("The drawing response exceeded its size limit.");
    if (!this.inArray) {
      const prefix = /^\s*\{\s*"steps"\s*:\s*\[/.exec(this.buffer);
      if (!prefix) return;
      this.buffer = this.buffer.slice(prefix[0].length);
      this.inArray = true;
    }
    this.buffer = this.buffer.trimStart().replace(/^,\s*/, "");
    while (this.buffer.trimStart().startsWith("{")) {
      this.buffer = this.buffer.trimStart();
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
      if (++this.count > 6) throw Error("The drawing response exceeded six steps.");
      const step = readDrawingSteps({ steps: [JSON.parse(this.buffer.slice(0, end))] }, this.request)[0];
      this.show(step);
      this.buffer = this.buffer.slice(end).trimStart();
      if (this.buffer.startsWith(",")) this.buffer = this.buffer.slice(1);
      else break;
    }
  }

  complete(steps: DrawingStep[]): void {
    if (!this.count) {
      for (const step of steps) this.show(step);
      this.count = steps.length;
    }
    if (steps.length !== this.count) throw Error("The drawing stream was incomplete.");
  }
}

export const visualGuide = " Choose the smallest visual that explains the mechanism. Use cube, sphere, cone, cylinder or pyramid for 3D solids inside opposite corners. Use wave for one sinusoidal cycle in a bounding rectangle. Keep labels outside shapes with room to the right. " +
  "Examples: pressure → surface and several perpendicular impact arrows, not just weight. Mechanics → isolate one body, arrows from it for each actual force. Waves → wave, midline and amplitude arrow. Optics → interface, normal and bent ray. Circuits → connected terminals and labeled nodes. Chemistry → spheres for atoms with lines for bonds, preserve molecular geometry. Biology → membrane with directional transport arrows. Astronomy → central sphere, orbit ellipse and tangent velocity. Calculus → axes, curve and a tangent when meaningful. Geometry → shaded solid with dimension lines. Avoid invented numbers. Label schematic views as such when scale matters.";

export function drawingInstructions(request: DrawingRequest, streaming = false): string {
  const geometry = request.kind === "flow"
    ? " Create a flowchart with two to four ordered node labels, at most 36 characters per label."
    : " Draw a sketch with up to twelve items in pen order. Use normalized x/y and toX/toY in the range 0 to 1. " +
      "For boxes and ellipses, give the top-left and bottom-right corners. Text uses x/y as its baseline. " +
      "Use resistor and capacitor endpoints for circuit terminals, lines for wires, and curved-arrow for feedback. " +
      "Use short text labels, at most 32 characters. On other items use empty text." + visualGuide;
  return (streaming
    ? " Return a steps array with one to three entries by default, and up to six only when needed. Each entry must " +
      "include a complete cumulative diagram containing all drawing content so far, plus one short natural spoken " +
      "cue for that step. Preserve every prior label or shape exactly and in the same order, and keep the same title " +
      "in every diagram. Do not repeat prior narration or include a separate final answer. Use a short title." + geometry
    : " Create one diagram for Omni's desktop canvas. Use a short title." + geometry) +
    (request.automatic ? " Illustrate every scientific concept, including unfamiliar ones. For non-science questions return one null diagram and answer naturally in narration." : "") +
    " Prefer one cue for a definition, two for a mechanism, more only for a necessary derivation or requested walkthrough. Keep each cue under 25 spoken words." +
    (request.useScreen
      ? " Ground the drawing in the supplied current screenshot. First identify the actual on-screen subject. " +
        "Use its visible words, objects, or code to label the drawing. If the relevant details are unreadable " +
        "or unavailable, return a null diagram and explain what is missing. Do not substitute a generic example."
      : "") +
    (streaming ? " Leave out ASCII art, fenced code, and text-only diagrams."
      : " Put the visual in diagram. In answer, give one or two short conversational sentences in plain text. " +
        "Describe the key takeaway while Omni draws, in the same order as the visual. Add depth only when requested or needed. " +
        "Leave out ASCII art, fenced code, and text-only diagrams.");
}

export function readDrawingAnswer(value: unknown, request: DrawingRequest): { diagram: StudyDiagram | null; answer: string } {
  const { diagram, answer } = object(value);
  const visual = readDiagram(diagram);
  if ((visual?.kind !== request.kind && !(diagram === null && (request.useScreen || request.automatic))) ||
      typeof answer !== "string" || !answer.trim() || answer.length > 1400) {
    throw Error("The model did not return a usable desktop drawing.");
  }
  return { diagram: visual ?? null, answer: answer.trim() };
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
    if ((shape === "box" || shape === "ellipse" || shape === "wave" || solids.some(s => s === shape)) &&
        (toX <= x || toY <= y)) return;
    if ((shape === "resistor" || shape === "capacitor" || shape === "curved-arrow") && x === toX && y === toY) return;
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

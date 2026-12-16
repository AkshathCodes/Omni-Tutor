import { app, BrowserWindow, ipcMain, Menu, nativeImage, safeStorage, screen, session, Tray } from "electron";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { alignMarkToLabel, effectiveProvider, makeCloudQuestion, object, sameBounds, screenCommand, validateAnnotation, wantsCurrentScreen, type Mark } from "./contracts";
import { DesktopOverlay, lockWindow, sameMarkPixels, secureWindowOptions, views } from "./desktop";
import { listModels, sampleFrame, streamDemo, streamOllama } from "./providers";
import { cleanSettings, loadData, saveData, type Session } from "./store";
import { notchBounds } from "./notch";
import { ChatGPTConnection } from "./chatgpt";
import { closeSpeech, shutdownSpeech, getTarget, prepareSpeech, resolveWindowAnchor, takeCapture, speak, transcribe, warmSpeech, watchHotkey, type Capture, type ScreenTarget, type WindowIdentity } from "./windows";
import { startListener, hasZipformer, warmListener, shutdownListener } from "./listener";
import { chooseFrontierModel, isQuickQuestion } from "./routing";
import { drawingRequest, teachingVisual, isStudyRequest, presentStudy, StudyFeed, type DrawingTurn, type StudyDiagram } from "./study";
import { NarrationBuffer, narrationText } from "./narration";

const name = "Omni Tutor";
app.setName(name);
const defaultProfile = path.join(app.getPath("appData"), name);
const localAppData = process.env.LOCALAPPDATA;
if (process.platform === "win32" && localAppData && path.isAbsolute(localAppData) &&
    app.getPath("userData") === defaultProfile) {
  const profile = path.join(localAppData, name);
  mkdirSync(profile, { recursive: true });
  app.setPath("userData", profile);
}
app.setAppUserModelId("com.squirrel.OmniTutor.OmniTutor");

function handleInstaller(): boolean {
  const flag = process.argv[1];
  if (!app.isPackaged || !["--squirrel-install", "--squirrel-updated", "--squirrel-uninstall",
    "--squirrel-obsolete"].includes(flag)) return false;
  const update = path.resolve(path.dirname(process.execPath), "..", "Update.exe");
  if (flag === "--squirrel-obsolete" || !existsSync(update)) {
    app.quit();
    return true;
  }
  const command = flag === "--squirrel-uninstall" ? "--removeShortcut" : "--createShortcut";
  const child = spawn(update, [command, path.basename(process.execPath)], { windowsHide: true });
  child.once("error", () => app.quit());
  child.once("exit", () => app.quit());
  return true;
}

if (handleInstaller()) {
  // Squirrel owns this launch.
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  warmListener();
  app.whenReady().then(start).catch(error => {
    shutdownListener();
    console.error("Omni Tutor startup failed:", error);
    app.exit(1);
  });
}

function start(): void {
  // Developer timing only. Never log prompts, transcripts, identities or media.
  const timing = (stage: string, since: number) => {
    if (process.env.OMNI_TIMINGS === "1") console.info("[Omni]", stage, Date.now() - since, "ms");
  };
  let releasedAt = 0;
  const filename = path.join(app.getPath("userData"), "tutor.json");
  let listener: ReturnType<typeof startListener> | undefined;
  function cancelListener() {
    listener?.cancel();
    listener = undefined;
  }
  const historyCipher = {
    decrypt: (value: string) => safeStorage.decryptString(Buffer.from(value, "base64")),
    encrypt: (value: string) => safeStorage.encryptString(value).toString("base64"),
  };
  const data = loadData(filename, historyCipher);
  const newSession = (): Session => ({ id: randomUUID(), created: Date.now(), messages: [] });
  let current = data.current ?? newSession();
  let recent = data.recent;
  let settings = data.settings;
  let workspace: BrowserWindow | undefined;
  let floating: BrowserWindow | undefined;
  let tray: Tray;
  let panelOpening = false;
  let notchOpen = false;
  let notchCompanion = false;
  let notchDisplay: number | undefined;
  let shortcutAvailable = false;
  let hotkeyTurn: { owner: number; held: boolean } | undefined;
  let hotkeyTimeout: NodeJS.Timeout | undefined;
  let target: ScreenTarget | null = null;
  let capture: Capture | null = null;
  let attachmentAvailable = false;
  let captureExpiry: NodeJS.Timeout | undefined;
  let capturing: AbortController | undefined;
  let generation: AbortController | undefined;
  let studyProgress: { current: number; owner: number; waiting: boolean } | undefined;
  let advanceStudy: (() => void) | undefined;
  let speechRecognition: { controller: AbortController; owner: number } | undefined;
  let microphone: number | null = null;
  let mark: Mark | null = null;
  let draft = "";
  let status = "ready";
  let error = "";
  let quitting = false;
  const overlay = new DesktopOverlay();
  const chatgpt = new ChatGPTConnection(() => notify());

  const windows = () => [workspace, floating].filter((window): window is BrowserWindow =>
    !!window && !window.isDestroyed());
  const broadcast = (channel: string, value: unknown) => {
    for (const window of windows()) window.webContents.send(channel, value);
  };
  const snapshot = () => ({
    settings,
    chatgpt: { status: chatgpt.state.status, sharing: chatgpt.state.sharing },
    chatgptModels: chatgpt.models, messages: current.messages, currentId: current.id, draft, status, error,
    microphone, mark, shortcutAvailable, hasTarget: !!target, notchOpen, notchCompanion, panelOpening,
    hotkeyOwner: hotkeyTurn?.owner, hotkeyHeld: hotkeyTurn?.held,
    study: studyProgress,
    streamingAvailable: process.platform === "win32",
    voiceEngine: hasZipformer ? "Zipformer · English, on device" : "Windows speech · streaming on device",
    recent: recent.map(item => ({ id: item.id, created: item.created, title:
      item.messages.find(message => message.role === "user")?.content.slice(0, 90) ?? "Study session" })),
    capture: capture ? {
      id: capture.id, name: capture.name, size: capture.size, attached: attachmentAvailable,
      kind: capture.source.kind, hasDesktopBounds: !!capture.bounds,
    } : null,
    displays: screen.getAllDisplays().map(item => ({ id: item.id, label: item.label || "Display" })),
  });
  const notify = () => broadcast("tutor:state", snapshot());

  function persist(): void {
    try {
      saveData(filename, { settings, current, recent }, historyCipher);
    } catch {
      error = "Omni Tutor could not save its local settings or history.";
    }
  }
  function stop(): void {
    cancelListener();
    if (hotkeyTurn) clear();
    generation?.abort();
    speechRecognition?.controller.abort();
    if (status === "listening") status = "ready";
    microphone = null;
    overlay.clearMark();
    notify();
  }
  let canvasRevision = 0;
  function clear(): void {
    canvasRevision++;
    capturing?.abort();
    if (hotkeyTurn) {
      cancelListener();
      clearTimeout(hotkeyTimeout);
      if (microphone === hotkeyTurn.owner) microphone = null;
      if (speechRecognition?.owner === hotkeyTurn.owner) speechRecognition.controller.abort();
      if (status === "listening") status = "ready";
      if (hotkeyTurn.held && notchOpen && floating && !floating.isDestroyed()) floating.setFocusable(true);
      hotkeyTurn = undefined;
    }
    clearTimeout(captureExpiry);
    capture = null;
    attachmentAvailable = false;
    mark = null;
    overlay.clearMark();
  }

  function createWindow(kind: "workspace" | "notch"): BrowserWindow {
    const isNotch = kind === "notch";
    const window = new BrowserWindow({
      title: name,
      ...(isNotch
        ? { ...notchBounds(screen.getPrimaryDisplay().workArea, false), transparent: true,
          frame: false, focusable: false, resizable: false, movable: false, hasShadow: false,
          maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true }
        : { width: 1240, height: 810, minWidth: 810, minHeight: 650,
          backgroundColor: settings.theme === "light" ? "#f4f4f6" : "#060607" }),
      show: false, autoHideMenuBar: true,
      webPreferences: secureWindowOptions("preload"),
    });
    lockWindow(window);
    window.removeMenu();
    window.once("ready-to-show", () => {
      if (isNotch && (!notchOpen || hotkeyTurn)) window.showInactive();
      else window.show();
    });
    const stopOwnedAudio = () => {
      const id = window.webContents.id;
      if (microphone === id || speechRecognition?.owner === id || studyProgress?.owner === id) stop();
    };
    window.on("hide", stopOwnedAudio);
    window.on("close", () => {
      stopOwnedAudio();
      clear();
      target = null;
      notify();
    });
    void window.loadFile(path.join(views, "index.html"), { hash: kind });
    return window;
  }

  function openWorkspace(): void {
    if (workspace && !workspace.isDestroyed()) {
      workspace.show();
      workspace.focus();
      return;
    }
    workspace = createWindow("workspace");
    workspace.once("closed", () => { workspace = undefined; });
  }

  function positionNotch(): void {
    if (!floating || floating.isDestroyed()) return;
    const display = screen.getAllDisplays().find(item => item.id === notchDisplay) ?? screen.getPrimaryDisplay();
    notchDisplay = display.id;
    const bounds = notchBounds(display.workArea, notchOpen && (notchCompanion ? "companion" : true));
    floating.setBounds(bounds);
    // Windows can enforce a taller outer frame. Shape the clickable area to the compact bounds.
    floating.setShape(notchOpen ? [] : [{ x: 0, y: 0, width: bounds.width, height: bounds.height }]);
  }

  function ensureNotch(): BrowserWindow {
    if (floating && !floating.isDestroyed()) return floating;
    floating = createWindow("notch");
    floating.once("closed", () => {
      floating = undefined;
      notchOpen = false;
      overlay.stopCursor();
    });
    positionNotch();
    return floating;
  }

  function collapseNotch(): void {
    notchOpen = false;
    if (floating && !floating.isDestroyed()) {
      const id = floating.webContents.id;
      if (microphone === id || speechRecognition?.owner === id || studyProgress?.owner === id) stop();
      floating.blur();
      floating.setFocusable(false);
      positionNotch();
    }
    overlay.stopCursor();
    clear();
    target = null;
    notify();
  }

  async function openFloating(): Promise<void> {
    if (panelOpening || quitting) return;
    if (notchOpen) {
      collapseNotch();
      return;
    }
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    if (hotkeyTurn || generation) {
      notchOpen = notchCompanion = true;
      const window = ensureNotch();
      positionNotch();
      window.setFocusable(true);
      window.show();
      notify();
      return;
    }
    panelOpening = true;
    clear();
    target = null;
    error = "";
    notify();
    try {
      const foreground = await getTarget(AbortSignal.timeout(4500));
      if (foreground) target = { kind: "window", target: foreground };
    } catch {
      error = "The foreground window could not be identified. A display can still be selected.";
    } finally {
      panelOpening = false;
    }
    if (quitting) return;
    notchDisplay = display.id;
    const window = ensureNotch();
    notchOpen = true;
    notchCompanion = true;
    positionNotch();
    window.setFocusable(true);
    if (!window.webContents.isLoading()) {
      window.show();
      window.focus();
    }
    overlay.startCursor(() => notchOpen, () => status, () => settings.reducedMotion);
    notify();
  }

  let interruptedBy: WindowIdentity | undefined;
  function releaseHotkey(): void {
    interruptedBy = undefined;
    if (!hotkeyTurn?.held) return;
    clearTimeout(hotkeyTimeout);
    hotkeyTurn.held = false;
    releasedAt = Date.now();
    notify();
  }

  function rememberCapture(frame: Capture): void {
    clearTimeout(captureExpiry);
    capture = frame;
    attachmentAvailable = true;
    captureExpiry = setTimeout(() => {
      capture = null;
      attachmentAvailable = false;
      mark = null;
      overlay.clearAnnotation();
      notify();
    }, 120_000);
  }

  async function drawHotkeyMark(frame: Capture, candidate: Mark, signal: AbortSignal,
    local = false, playback?: Promise<void>): Promise<void> {
    if (!frame.bounds || frame.source.kind !== "window") return;
    const check = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);
    const label = (candidate?.type === "circle" || candidate?.type === "box" || candidate?.type === "underline")
      ? candidate.label : undefined;
    const region = candidate;
    const fresh = await takeCapture(frame.source, check, { visibleRegion: region, label }).catch(() => null);
    if (!fresh?.bounds || !sameBounds(fresh.bounds, frame.bounds) ||
        !(local || studyProgress ? sameMarkPixels(frame, fresh, region) : fresh.fingerprint === frame.fingerprint) ||
        check.aborted || capture !== frame) return;
    const current = () => !signal.aborted && capture === frame;
    const verified = validateAnnotation({ ...candidate, frameId: fresh.id }, fresh);
    if (!verified) return;
    const snapped = label && !local ? alignMarkToLabel(verified, fresh.labelBounds, fresh) : verified;
    const aligned = snapped.x >= region.x && snapped.y >= region.y &&
      snapped.x + snapped.width <= region.x + region.width && snapped.y + snapped.height <= region.y + region.height
      ? snapped : verified;
    const targetWindow = frame.source.target;
    const labelId = fresh.labelId;
    const labelBounds = fresh.labelBounds;
    const anchored = !!labelBounds && (local ? sameBounds(aligned, labelBounds) : aligned !== verified);
    const resolve = anchored && label && labelId
      ? (tracking: AbortSignal) => resolveWindowAnchor(targetWindow, label, labelId, AbortSignal.any([signal, tracking]))
      : undefined;
    // The resolver verifies visibility of the exact element bounds on every update.
    const drawable = resolve && labelBounds
      ? validateAnnotation({ ...aligned, ...labelBounds }, fresh)
      : aligned;
    if (!drawable) return;
    if (drawable !== verified) {
      mark = { ...drawable, frameId: frame.id };
      notify();
    }
    await overlay.mark(fresh.bounds, drawable, settings.reducedMotion, current,
      studyProgress ? 12_000 : resolve ? 5_000 : undefined, resolve, playback).catch(() => {});
  }

  async function startHotkey(foreground: WindowIdentity): Promise<void> {
    if (generation && !capturing && !quitting && status !== "capturing") {
      interruptedBy = foreground;
      stop();
      return;
    }
    if (quitting || panelOpening || capturing || generation ||
        speechRecognition || microphone !== null) return;
    const companionHandle = foreground.owner === process.pid && notchOpen ? floating?.getNativeWindowHandle() : undefined;
    const fromCompanion = companionHandle && foreground.handle === String(companionHandle.length === 8
      ? companionHandle.readBigUInt64LE() : companionHandle.readUInt32LE());
    const source = foreground.owner !== process.pid ? { kind: "window" as const, target: foreground } :
      fromCompanion && target?.kind === "window" ? target : null;
    clear();
    target = source;
    error = "";
    notchDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id;
    const window = ensureNotch();
    hotkeyTurn = { owner: window.webContents.id, held: true };
    releasedAt = 0;
    notchOpen = false;
    positionNotch();
    window.setFocusable(false);
    window.showInactive();
    overlay.startCursor(() => notchOpen || !!hotkeyTurn?.held, () => status, () => settings.reducedMotion);
    microphone = hotkeyTurn.owner;
    status = "listening";
    hotkeyTimeout = setTimeout(releaseHotkey, 29_000);
    const controller = new AbortController();
    capturing = controller;
    notify();
    try {
      if (!source) {
        error = "Focus the study window and hold Ctrl + Left Alt again, or send a text-only question here.";
        return;
      }
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(16000)]);
      const captureStart = Date.now();
      const frame = await takeCapture(source, signal);
      timing("capture", captureStart);
      if (!controller.signal.aborted) rememberCapture(frame);
    } catch {
      if (!controller.signal.aborted) error = "Windows could not capture a study window. Focus it and hold Ctrl + Left Alt again.";
    } finally {
      capturing = undefined;
      if (microphone === null && !speechRecognition) status = "ready";
      notify();
    }
  }

  function handle(channel: string, action: (event: Electron.IpcMainInvokeEvent, ...args: unknown[]) => unknown): void {
    ipcMain.handle("tutor:" + channel, (event, ...args: unknown[]) => {
      if (!windows().some(window => window.webContents === event.sender) ||
          event.senderFrame !== event.sender.mainFrame) throw Error("Untrusted renderer.");
      return action(event, ...args);
    });
  }
  const allowAudio = (contents: Electron.WebContents | null) =>
    !!contents && microphone === contents.id && windows().some(window => window.webContents === contents);

  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(permission === "media" && allowAudio(contents) &&
      "mediaTypes" in details && details.mediaTypes?.length === 1 && details.mediaTypes[0] === "audio");
  });
  session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) =>
    permission === "media" && allowAudio(contents) && "mediaType" in details && details.mediaType === "audio");

  handle("state", event => ({ ...snapshot(), client: event.sender.id }));
  handle("next-study", event => {
    if (studyProgress?.owner === event.sender.id) advanceStudy?.();
  });
  handle("preview", (_event, id) => capture && capture.id === id ? "data:image/jpeg;base64," + capture.jpeg : null);
  handle("models", async () => listModels().catch(() => []));
  function selectAvailableModel(): void {
    if (chatgpt.models.length && !chatgpt.models.some(model => model.slug === settings.chatgptModel)) {
      const preferred = chatgpt.models.find(model => model.slug === "gpt-6.1-terra") ?? chatgpt.models[0];
      settings = { ...settings, chatgptModel: preferred.slug };
      persist();
    }
  }
  handle("account", async (_event, action) => {
    if (action !== "connect" && action !== "disconnect" && action !== "cancel" &&
        action !== "usage" && action !== "models") return "";
    if (generation && action !== "usage") return "Stop the current turn before changing accounts.";
    try {
      await chatgpt.action(action);
      if (action === "connect" && chatgpt.state.status === "connected" && chatgpt.state.sharing) {
        await chatgpt.action("models");
      }
      if (action === "models" || action === "connect") {
        selectAvailableModel();
        if (chatgpt.state.status === "connected" && chatgpt.state.sharing && !chatgpt.models.length) {
          return "No eligible reasoning model was listed for this ChatGPT account.";
        }
      }
      return chatgpt.state.error?.message ?? "";
    } catch (err) {
      return chatgpt.state.error?.message ??
        (err instanceof Error && err.name === "ChatGPTError" ? err.message : "ChatGPT account action failed.");
    } finally {
      if (action === "disconnect" && chatgpt.state.status === "disconnected") {
        settings = { ...settings, cloudConsent: false, chatgptModel: "" };
        persist();
      }
      notify();
    }
  });
  handle("window", (_event, action) => {
    if (action === "open") openWorkspace();
    if (action === "float") void openFloating();
    if (action === "dismiss") collapseNotch();
    if (action === "dashboard" && notchOpen && notchCompanion && !hotkeyTurn?.held) {
      notchCompanion = false;
      positionNotch();
      notify();
    }
  });
  handle("settings", (_event, input) => {
    if (generation || speechRecognition || microphone !== null) {
      error = "Stop the current turn before changing settings.";
      notify();
      return;
    }
    error = "";
    const requested = object(input);
    if (requested.chatgptModel && !chatgpt.models.some(model => model.slug === requested.chatgptModel)) {
      delete requested.chatgptModel;
    }
    settings = cleanSettings(requested, settings);
    persist();
    notify();
  });
  handle("clear", () => { clear(); error = ""; notify(); });
  handle("stop", () => stop());

  handle("capture", async (_event, input) => {
    if (capturing || generation || speechRecognition || microphone !== null) return;
    const { kind, displayId } = object(input);
    const source = kind === "window" ? target : kind === "display" &&
      typeof displayId === "number" && Number.isInteger(displayId)
      ? { kind: "display" as const, target: displayId } : null;
    if (!source) {
      error = "Focus the study window and hold Ctrl + Left Alt, or select a display here.";
      notify();
      return;
    }
    clear();
    const controller = new AbortController();
    capturing = controller;
    error = "";
    status = "capturing";
    notify();
    try {
      const result = await takeCapture(source, AbortSignal.any([controller.signal, AbortSignal.timeout(16000)]));
      if (!controller.signal.aborted) {
        rememberCapture(result);
      }
    } catch (err) {
      if (!controller.signal.aborted) error = err instanceof Error && !("cmd" in err)
        ? err.message : "Windows could not capture that source.";
    } finally {
      capturing = undefined;
      status = "ready";
      notify();
    }
  });

  handle("desktopMark", async () => {
    const frame = capture;
    const candidate = frame ? validateAnnotation(mark, frame) : null;
    if (capturing || generation || speechRecognition || microphone !== null) return;
    if (!frame?.bounds || !candidate) {
      error = "Capture the window again if you want to point on the desktop.";
      notify();
      return;
    }
    const controller = new AbortController();
    capturing = controller;
    status = "capturing";
    error = "";
    notify();
    try {
      const fresh = await takeCapture(frame.source, AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]));
      if (!fresh.bounds || fresh.fingerprint !== frame.fingerprint ||
          !sameBounds(frame.bounds, fresh.bounds) || !validateAnnotation(candidate, frame)) {
        error = "The study surface changed. The mark is still available in the screenshot preview.";
        return;
      }
      await overlay.mark(fresh.bounds, candidate, settings.reducedMotion,
        () => !controller.signal.aborted && capture === frame);
    } catch {
      if (!controller.signal.aborted) error = "Windows could not verify the position of the desktop mark.";
    } finally {
      capturing = undefined;
      status = "ready";
      notify();
    }
  });

  ipcMain.on("tutor:audio-chunk", (event, input) => {
    if (microphone !== event.sender.id || event.senderFrame !== event.sender.mainFrame ||
        !windows().some(window => window.webContents === event.sender) ||
        !(input instanceof ArrayBuffer) || !input.byteLength || input.byteLength > 32000 || input.byteLength % 2) return;
    listener ??= startListener();
    listener.push(input);
  });
  handle("microphone", (event, enabled) => {
    if (enabled === false && microphone === event.sender.id) {
      cancelListener();
      microphone = null;
      if (status === "listening") status = capturing ? "capturing" : "ready";
      notify();
      return true;
    }
    if (enabled !== true || microphone !== null || generation || capturing || speechRecognition) return false;
    microphone = event.sender.id;
    status = "listening";
    error = "";
    notify();
    return true;
  });
  handle("transcribe", async (event, input) => {
    if (microphone !== event.sender.id || hotkeyTurn?.held) return "";
    microphone = null;
    if (!(input instanceof ArrayBuffer) || input.byteLength < 1600 ||
        input.byteLength > 32_000 * 31 || input.byteLength % 2) {
      cancelListener();
      status = capturing ? "capturing" : "ready";
      error = "Record a spoken question before transcribing.";
      notify();
      return "";
    }
    const controller = new AbortController();
    speechRecognition = { controller, owner: event.sender.id };
    const transcriptionStart = Date.now();
    status = "transcribing";
    notify();
    try {
      const active = listener;
      listener = undefined;
      const streamed = await active?.finish(input, controller.signal);
      controller.signal.throwIfAborted();
      const text = streamed || await transcribe(input, controller.signal);
      timing(streamed ? "stream finalization" : "batch transcription", transcriptionStart);
      if (!text) error = "No speech detected. Try again or type your question.";
      return text.slice(0, 4000);
    } catch {
      if (!controller.signal.aborted) error = "Windows speech recognition is unavailable. Check your installed speech language or type your question.";
      return "";
    } finally {
      speechRecognition = undefined;
      status = capturing ? "capturing" : "ready";
      notify();
    }
  });

  handle("session", (_event, action, id) => {
    if (generation || capturing || speechRecognition || microphone !== null) return;
    if (action === "new" || action === "open") {
      const index = recent.findIndex(entry => entry.id === id);
      if (action === "open" && index < 0) return;
      const next = action === "open" ? recent.splice(index, 1)[0] : newSession();
      if (current.messages.length) recent = [current, ...recent].slice(0, 24);
      current = next;
    } else if (action === "delete") {
      recent = recent.filter(entry => entry.id !== id);
      if (id === current.id) current = newSession();
    } else if (action === "deleteAll") {
      recent = [];
      current = newSession();
    } else return;
    clear();
    error = "";
    persist();
    notify();
  });

  handle("ask", async (event, input) => {
    if (typeof input !== "string" || input.length > 4000 || !input.trim() ||
        generation || capturing || speechRecognition || microphone !== null) return false;
    const hotkey = hotkeyTurn;
    if (hotkey && hotkey.owner !== event.sender.id) return false;
    const provider = effectiveProvider(settings);
    const turnSettings = settings;
    const owner = BrowserWindow.fromWebContents(event.sender);
    const question = input.trim();
    let attached = attachmentAvailable && capture && Date.now() - capture.capturedAt < 120_000 ? capture : null;
    const drawingIntent = provider === "demo" || isQuickQuestion(question) ? drawingRequest(question)
      : teachingVisual(question, !!attached, !!hotkey);
    if (hotkey && (drawingIntent ? !drawingIntent.useScreen : !wantsCurrentScreen(question) && isQuickQuestion(question))) {
      attached = null;
      attachmentAvailable = false;
    }
    if ((drawingIntent?.useScreen ?? wantsCurrentScreen(question)) &&
        (!attached || Date.now() - attached.capturedAt >= 30_000)) {
      const source = attached?.source ?? target;
      if (!source || !owner?.isVisible()) {
        error = "Open Omni over your study window or use Screen to attach a screenshot, then send the question.";
        notify();
        return false;
      }
      const controller = new AbortController();
      capturing = controller;
      status = "capturing";
      error = "";
      notify();
      try {
        attached = await takeCapture(source, AbortSignal.any([controller.signal, AbortSignal.timeout(16_000)]));
        if (controller.signal.aborted || owner.isDestroyed() || !owner.isVisible() || settings !== turnSettings) return false;
        rememberCapture(attached);
      } catch {
        if (!controller.signal.aborted) error = "Windows could not capture that window. Use Screen to select a visible study window or display.";
        return false;
      } finally {
        capturing = undefined;
        status = "ready";
        notify();
      }
    }
    const screenFrame = attached;
    const command = screenFrame && screenCommand(input);
    if (screenFrame && command && screenFrame.source.kind === "window" && owner?.isVisible()) {
      const local = new AbortController();
      generation = local;
      status = "capturing";
      error = "";
      if (owner.isFocused()) owner.blur();
      notify();
      try {
        const checked = await takeCapture(screenFrame.source,
          AbortSignal.any([local.signal, AbortSignal.timeout(5000)]), { label: command.label }).catch(() => null);
        if (local.signal.aborted || capture !== screenFrame || hotkey !== hotkeyTurn) return false;
        const candidate = checked?.labelBounds
          ? validateAnnotation({ ...command, ...checked.labelBounds, frameId: screenFrame.id, confidence: 1 },
            screenFrame, screenFrame.capturedAt) : null;
        if (candidate && checked && sameMarkPixels(screenFrame, checked, candidate)) {
          mark = candidate;
          attachmentAvailable = false;
          const answer = "Marked " + command.label + ".";
          current.messages = [...current.messages, { role: "user" as const, content: input.trim() },
            { role: "assistant" as const, content: answer }].slice(-60);
          notify();
          await drawHotkeyMark(screenFrame, candidate, local.signal, true);
          if (settings.speak && !local.signal.aborted) await speak(answer, local.signal).catch(() => {});
          hotkeyTurn = undefined;
          persist();
          return true;
        }
      } finally {
        generation = undefined;
        status = "ready";
        notify();
      }
    }
    if (provider === "demo" && (screenFrame || drawingIntent)) {
      error = drawingIntent ? "Choose Frontier or a local model to draw on the desktop." :
        "Choose Frontier or a local vision model to ask about your screenshot. The offline demo uses sample lessons.";
      notify();
      return false;
    }
    let cloudQuestion;
    if (provider === "chatgpt") {
      if (chatgpt.state.status !== "connected" || !chatgpt.state.sharing || !turnSettings.cloudConsent) {
        error = (command ? "Could not match that label to this screenshot. " : "") +
          "Connect your ChatGPT account and enable plan usage in Settings.";
      } else if (!chatgpt.models.some(model => model.slug === turnSettings.chatgptModel)) {
        error = "Refresh the ChatGPT reasoning model list in Settings.";
      } else error = "";
      if (error) { notify(); return false; }
      if (!owner?.isVisible()) return false;
      if (!turnSettings.backgroundConsent) {
        error = "Enable automatic Frontier sending in Settings.";
        notify();
        return false;
      }
      cloudQuestion = makeCloudQuestion(input, true)?.[0];
      if (!cloudQuestion) return false;
      if (screenFrame && owner.isFocused()) owner.blur();
    }
    const controller = new AbortController();
    generation = controller;
    const signal = controller.signal;
    const timeout = setTimeout(() => controller.abort("timeout"), 150_000);
    const frame = screenFrame;
    if (frame) attachmentAvailable = false;
    const frameForMarks = frame ?? (provider === "demo" ? { ...sampleFrame, capturedAt: Date.now() } : null);
    const exchange = [...current.messages.slice(-14), { role: "user" as const, content: question }];
    current.messages = [...current.messages, exchange.at(-1)!].slice(-59);
    draft = "";
    error = "";
    mark = null;
    status = "thinking";
    overlay.clearMark();
    notify();

    const narration = new NarrationBuffer();
    const narrate = !!hotkey || turnSettings.speak || /\b(?:out loud|aloud|with voice)\b/i.test(question);
    if (narrate) warmSpeech(signal);
    let speech = Promise.resolve();
    let pendingDiagram: StudyDiagram | undefined;
    let previousDiagram: StudyDiagram | undefined;
    let finishPlayback!: () => void;
    const playback = new Promise<void>(resolve => { finishPlayback = resolve; });
    let candidate: Mark | null = null;
    const display = frame?.bounds ? screen.getDisplayMatching(frame.bounds)
      : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    if (drawingIntent || (screenFrame && isStudyRequest(question))) {
      void overlay.prepare(display.workArea).catch(() => {});
    }
    const currentTurn = () => generation === controller && !signal.aborted;
    const requestStart = Date.now();
    const turnStart = hotkey && releasedAt ? releasedAt : requestStart;
    let firstAudio = true;
    let firstResponse = true;
    function receivedResponse() {
      if (firstResponse) timing("first response", requestStart);
      firstResponse = false;
    }
    const revision = canvasRevision;
    let annotationReady: Promise<void> | undefined;
    async function present(text: string, diagram?: StudyDiagram): Promise<void> {
      if (!currentTurn()) return;
      let drawing: Promise<void> | undefined;
      const start = (durationMs?: number, startedAt = Date.now()) => {
        if (!diagram || drawing || !currentTurn()) return;
        if (owner?.isFocused()) owner.blur();
        const current = () => currentTurn() && revision === canvasRevision;
        drawing = overlay.illustrate(display.workArea, { x: .04, y: .08, width: .92, height: .86 },
          diagram, turnSettings.reducedMotion, current, narrate ? playback : undefined,
          { startedAt, durationMs: durationMs ?? (narrate && text ? Math.max(900, text.split(/\s+/).length * 360) : undefined),
            previousDiagram })
          .catch(() => { if (currentTurn()) error = "Omni could not open the desktop canvas."; });
        previousDiagram = diagram;
      };
      if (narrate && text.trim()) {
        status = "speaking";
        notify();
        const speechStart = Date.now();
        try {
          await speak(text, signal, false, (duration, timestamp) => {
            if (firstAudio) {
              firstAudio = false;
              timing("first speech synthesis", speechStart);
              timing("turn to playback", turnStart);
            }
            start(duration, timestamp);
          });
        }
        catch { if (currentTurn()) error = "Windows speech playback was unavailable."; }
      }
      start();
      await drawing;
    }
    const queuedLines: string[] = [];
    let speaking = false;
    function queueSpeech(text: string): void {
      const diagram = pendingDiagram;
      pendingDiagram = undefined;
      queuedLines.push(text);
      if (narrate && speaking && queuedLines.length === 1) prepareSpeech(text, signal);
      speech = speech.then(async () => {
        queuedLines.shift();
        if (!currentTurn()) return;
        if (annotationReady) {
          if (narrate && text) prepareSpeech(text, signal);
          await annotationReady;
          if (!currentTurn()) return;
        }
        speaking = true;
        const active = present(text, diagram);
        if (narrate && queuedLines[0]) prepareSpeech(queuedLines[0], signal);
        try { await active; }
        finally { speaking = false; }
      });
    }
    function append(text: string): void {
      receivedResponse();
      signal.throwIfAborted();
      if (draft.length + text.length > 30_000) throw Error("The response exceeded the session size limit.");
      if (status === "thinking") { status = "responding"; notify(); }
      draft += text;
      broadcast("tutor:token", { text });
    }
    function emit(text: string): void {
      append(text);
      if (narrate) narration.push(text).forEach(queueSpeech);
    }

    const proposals: { current: Mark | null } = { current: null };
    const guide = !drawingIntent && provider === "chatgpt" && screenFrame && isStudyRequest(question) ? new StudyFeed() : undefined;
    const desktopDrawing: DrawingTurn | undefined = drawingIntent ? {
      ...drawingIntent,
      show: diagram => { pendingDiagram = diagram; },
      step: (diagram, line) => {
        append((draft ? " " : "") + line);
        pendingDiagram = diagram ?? undefined;
        queueSpeech(narrationText(line));
      },
    } : undefined;
    const turn = { model: settings.model, messages: exchange,
      image: frame?.jpeg, frame: frameForMarks ?? undefined, signal, emit, drawing: desktopDrawing,
      mark: (input: unknown) => {
        const accepted = validateAnnotation(input, frameForMarks);
        if (!accepted) return;
        proposals.current = accepted;
        if (provider === "demo" && !frame) { mark = accepted; notify(); }
      },
    };
    try {
      if (provider === "demo") await streamDemo(turn);
      else if (provider === "chatgpt" && cloudQuestion) {
        const model = chooseFrontierModel(turnSettings.chatgptModel, chatgpt.models, question, !!screenFrame || !!drawingIntent);
        const streaming = chatgpt.stream({ model, question: cloudQuestion, signal, emit, drawing: desktopDrawing,
          ...(screenFrame ? { screen: { jpeg: screenFrame.jpeg, size: screenFrame.size,
            onStudyStep: guide ? step => { receivedResponse(); guide.push(step); } : undefined, propose: value => {
            proposals.current = validateAnnotation({ ...object(value), frameId: screenFrame.id },
              screenFrame, screenFrame.capturedAt);
            if (proposals.current && currentTurn() && capture === screenFrame) {
              mark = proposals.current;
              notify();
              annotationReady = drawHotkeyMark(screenFrame, mark, signal, false, narrate ? playback : undefined);
            }
          } } } : {}) });
        if (guide) {
          signal.addEventListener("abort", () => guide.finish(signal.reason), { once: true });
          void streaming.then(() => guide.finish(), error => guide.finish(error)).finally(() => clearTimeout(timeout));
        } else await streaming;
      } else if (provider === "ollama") {
        await streamOllama(turn);
        if (!draft.trim() && proposals.current) await streamOllama({ ...turn, mark: undefined });
      }
      if (!guide) clearTimeout(timeout);
      if (guide && screenFrame) {
        const waitForNext = () => !notchOpen ? Promise.resolve() : new Promise<void>(resolve => {
          const resume = () => {
            signal.removeEventListener("abort", resume);
            advanceStudy = undefined;
            resolve();
          };
          advanceStudy = resume;
          signal.addEventListener("abort", resume, { once: true });
          if (signal.aborted) { resume(); return; }
          status = "waiting";
          if (studyProgress) studyProgress.waiting = true;
          notify();
        });
        await presentStudy(guide, signal, async (step, index) => {
          studyProgress = { current: index + 1, owner: event.sender.id, waiting: false };
          status = narrate ? "speaking" : "responding";
          draft += (draft ? "\n\n" : "") + `Step ${index + 1}. ${step.title}\n${step.explanation}`;
          overlay.clearMark();
          mark = capture === screenFrame
            ? validateAnnotation({ ...object(step.mark), frameId: screenFrame.id }, screenFrame, screenFrame.capturedAt)
            : null;
          notify();
          if (mark && capture === screenFrame) {
            if (owner?.isFocused()) owner.blur();
            await drawHotkeyMark(screenFrame, mark, signal, false, narrate ? playback : undefined);
          }
          await present(narrationText(step.narration), !mark ? step.diagram : undefined);
          status = "responding";
          notify();
        }, waitForNext);
        return true;
      }
      if (!draft.trim()) throw Error("The model returned no explanation. Try a different question or model.");
      candidate = proposals.current;
      narration.finish().forEach(queueSpeech);
      if (candidate && provider === "ollama" && frame && capture === frame && validateAnnotation(candidate, frame)) {
        mark = candidate;
        notify();
      }
      if (annotationReady) await annotationReady;
      else if (candidate && screenFrame && capture === screenFrame && !signal.aborted) {
        mark = candidate;
        notify();
        await drawHotkeyMark(screenFrame, candidate, signal, false, narrate ? playback : undefined);
      }
      if (pendingDiagram) queueSpeech("");
      await speech;
    } catch (err) {
      if (!signal.aborted) {
        error = err instanceof Error ? err.message : "The tutor could not respond.";
        controller.abort();
      }
      if (signal.reason === "timeout") error = "The response timed out. Try a smaller model or question.";
    } finally {
      clearTimeout(timeout);
      finishPlayback();
      closeSpeech(signal);
      if (signal.aborted) overlay.clearMark();
      studyProgress = undefined;
      advanceStudy = undefined;
      if (draft.trim()) current.messages.push({ role: "assistant", content: draft });
      draft = "";
      status = "ready";
      generation = undefined;
      if (hotkeyTurn === hotkey) hotkeyTurn = undefined;
      persist();
      notify();
      if (interruptedBy) {
        const foreground = interruptedBy;
        interruptedBy = undefined;
        void startHotkey(foreground);
      }
    }
  });

  const icon = nativeImage.createFromPath(path.join(views, "badge.png"));
  tray = new Tray(icon);
  tray.setToolTip(name);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open workspace", click: openWorkspace },
    { label: "Open companion", click: () => void openFloating() },
    { type: "separator" },
    { label: "Quit Omni Tutor", click: () => app.quit() },
  ]));
  tray.on("double-click", openWorkspace);
  const stopHotkey = watchHotkey({
    availability: available => { shortcutAvailable = available; notify(); },
    down: foreground => void startHotkey(foreground),
    up: releaseHotkey,
  });
  const rebuildOverlay = () => {
    capturing?.abort();
    clear();
    overlay.reset();
    positionNotch();
    if (notchOpen) overlay.startCursor(() => notchOpen, () => status, () => settings.reducedMotion);
    notify();
  };
  screen.on("display-added", rebuildOverlay);
  screen.on("display-removed", rebuildOverlay);
  screen.on("display-metrics-changed", rebuildOverlay);
  app.on("second-instance", openWorkspace);
  app.on("activate", openWorkspace);
  app.on("window-all-closed", () => {});
  app.on("will-quit", () => {
    quitting = true;
    shutdownSpeech();
    shutdownListener();
    if (chatgpt.state.status === "connecting") void chatgpt.action("cancel").catch(() => {});
    capturing?.abort();
    stop();
    overlay.reset();
    tray.destroy();
    stopHotkey();
  });
  ensureNotch();
  warmSpeech(new AbortController().signal);
  void chatgpt.hydrate().then(async () => {
    if (settings.cloudConsent && chatgpt.state.status === "connected" && chatgpt.state.sharing) {
      await chatgpt.action("models");
      selectAvailableModel();
      notify();
    }
  }).catch(() => {});
}

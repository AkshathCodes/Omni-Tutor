import { BrowserWindow, ipcMain, nativeImage, screen } from "electron";
import path from "node:path";
import { sameBounds, type Bounds, type Mark } from "./contracts";
import type { StudyDiagram } from "./study";
import type { Capture } from "./windows";

export const views = path.resolve(__dirname, "../../src/tutor/view");

export function secureWindowOptions(preload: string): Electron.WebPreferences {
  return { preload: path.join(__dirname, preload + ".js"),
    sandbox: true, contextIsolation: true, nodeIntegration: false,
    webSecurity: true, spellcheck: false };
}

export function lockWindow(window: BrowserWindow): void {
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.on("will-attach-webview", (event) => event.preventDefault());
  window.setContentProtection(true);
}

export function sameMarkPixels(before: Capture, after: Capture, bounds: Bounds): boolean {
  if (before.fingerprint === after.fingerprint) return true;
  const { width, height } = before.size;
  if (after.size.width !== width || after.size.height !== height) return false;
  // Keep a small margin so a control's border and immediate surroundings participate in the check.
  const x = Math.max(0, Math.floor(bounds.x * width) - 8);
  const y = Math.max(0, Math.floor(bounds.y * height) - 8);
  const right = Math.min(width, Math.ceil((bounds.x + bounds.width) * width) + 8);
  const bottom = Math.min(height, Math.ceil((bounds.y + bounds.height) * height) + 8);
  const region = { x, y, width: right - x, height: bottom - y };
  const read = (frame: Capture) =>
    nativeImage.createFromBuffer(Buffer.from(frame.jpeg, "base64")).crop(region).toBitmap();
  const pixels = read(before);
  return pixels.length > 0 && pixels.equals(read(after));
}

export class DesktopOverlay {
  private windows = new Map<number, BrowserWindow>();
  private markerTimer?: NodeJS.Timeout;
  private anchorTracking?: AbortController;
  private cursorTimer?: NodeJS.Timeout;
  private marking = false;
  private independentDiagram = false;
  private drawingToken?: symbol;
  private nextCueId = 0;
  private pendingDiagram?: { cueId: number; senderId: number; resolve: () => void; timer: NodeJS.Timeout };
  private readonly diagramFinished = (event: Electron.IpcMainEvent, cueId: unknown) => {
    const pending = this.pendingDiagram;
    if (!pending || event.senderFrame !== event.sender.mainFrame ||
        !Number.isSafeInteger(cueId) || cueId !== pending.cueId ||
        event.sender.id !== pending.senderId) return;
    this.settleDiagram();
  };

  constructor() {
    ipcMain.on("tutor:diagram-finished", this.diagramFinished);
  }

  private settleDiagram(): void {
    const pending = this.pendingDiagram;
    if (!pending) return;
    this.pendingDiagram = undefined;
    clearTimeout(pending.timer);
    pending.resolve();
  }

  private async window(display: Electron.Display): Promise<BrowserWindow> {
    const existing = this.windows.get(display.id);
    if (existing && !existing.isDestroyed()) {
      if (existing.webContents.isLoading()) {
        await new Promise<void>(resolve => existing.webContents.once("did-finish-load", () => resolve()));
      }
      return existing;
    }
    const overlay = new BrowserWindow({
      ...display.bounds, show: false, frame: false, transparent: true, backgroundColor: "#00000000",
      focusable: false, hasShadow: false, resizable: false, movable: false,
      fullscreenable: false, alwaysOnTop: true, skipTaskbar: true,
      webPreferences: secureWindowOptions("overlay-preload"),
    });
    lockWindow(overlay);
    overlay.setIgnoreMouseEvents(true);
    overlay.setAlwaysOnTop(true, "screen-saver", -1);
    this.windows.set(display.id, overlay);
    try {
      await overlay.loadFile(path.join(views, "overlay.html"));
      return overlay;
    } catch (error) {
      if (!overlay.isDestroyed()) overlay.destroy();
      this.windows.delete(display.id);
      throw error;
    }
  }

  startCursor(visible: () => boolean, state: () => string, quiet: () => boolean): void {
    this.stopCursor();
    let busy = false;
    let previous: { window: BrowserWindow; x: number; y: number; state: string; reducedMotion: boolean } | undefined;
    this.cursorTimer = setInterval(async () => {
      if (!visible()) {
        if (!this.marking) for (const window of this.windows.values()) if (!window.isDestroyed()) window.hide();
        return;
      }
      if (busy || this.marking) return;
      busy = true;
      try {
        const point = screen.getCursorScreenPoint();
        const display = screen.getDisplayNearestPoint(point);
        const window = await this.window(display);
        if (!visible() || window.isDestroyed() || this.marking) return;
        for (const [id, other] of this.windows) {
          if (id !== display.id && !other.isDestroyed()) other.hide();
        }
        const position = {
          x: point.x - display.bounds.x + 17, y: point.y - display.bounds.y + 21,
          state: state(), reducedMotion: quiet(),
        };
        if (window.isVisible() && previous?.window === window && previous.x === position.x &&
            previous.y === position.y && previous.state === position.state &&
            previous.reducedMotion === position.reducedMotion) return;
        if (!window.isVisible()) window.showInactive();
        previous = { window, ...position };
        window.webContents.send("tutor:position", position);
      } catch {
        // The panel remains usable if an overlay cannot be loaded.
      } finally {
        busy = false;
      }
    }, 33);
  }

  async prepare(bounds: Bounds): Promise<void> {
    await this.window(screen.getDisplayMatching(bounds));
  }

  private async drawingWindow(bounds: Bounds, current: () => boolean, continuing = false) {
    if (!current()) return;
    const display = screen.getDisplayMatching(bounds);
    if (!continuing || !this.drawingToken) this.clearMark();
    else clearTimeout(this.markerTimer);
    const window = await this.window(display);
    if (window.isDestroyed() || !current()) return;
    this.marking = true;
    for (const [id, other] of this.windows) {
      if (id !== display.id && !other.isDestroyed()) other.hide();
    }
    window.showInactive();
    return { display, window };
  }

  async mark(bounds: Bounds, mark: Mark, reducedMotion: boolean, current: () => boolean, hold = 3200,
    resolveAnchor?: (signal: AbortSignal) => Promise<{ bounds: Bounds; region: Bounds } | null>,
    playback?: Promise<void>): Promise<void> {
    const target = await this.drawingWindow(bounds, current);
    if (!target) return;
    const { display, window } = target;
    this.independentDiagram = false;
    const cursor = screen.getCursorScreenPoint();
    const origin = !reducedMotion && screen.getDisplayNearestPoint(cursor).id === display.id
      ? { x: cursor.x - display.bounds.x + 17, y: cursor.y - display.bounds.y + 21 } : null;
    const render = (surface: Bounds, region: Bounds, animate: boolean) => {
      window.webContents.send("tutor:mark", {
        type: mark.type, label: mark.label, reducedMotion: reducedMotion || !animate,
        origin: animate ? origin : null,
        x: surface.x - display.bounds.x + surface.width * region.x,
        y: surface.y - display.bounds.y + surface.height * region.y,
        width: surface.width * region.width, height: surface.height * region.height,
      });
    };
    render(bounds, mark, true);
    if (playback) {
      const token = this.drawingToken = Symbol();
      this.markerTimer = setTimeout(() => {
        if (this.drawingToken === token) this.clearMark();
      }, 60_000);
      void playback.then(() => {
        if (this.drawingToken === token) this.markerTimer = setTimeout(() => this.clearMark(), 1500);
      });
    } else this.markerTimer = setTimeout(() => this.clearMark(), hold);
    if (resolveAnchor) {
      const tracking = new AbortController();
      this.anchorTracking = tracking;
      let previousBounds = bounds;
      let previousRegion: Bounds = mark;
      void (async () => {
        while (!tracking.signal.aborted && current()) {
          const target = await resolveAnchor(tracking.signal).catch(() => null);
          if (tracking.signal.aborted) return;
          if (!target || !current() || window.isDestroyed() || screen.getDisplayMatching(target.bounds).id !== display.id) break;
          if (!sameBounds(previousBounds, target.bounds) || !sameBounds(previousRegion, target.region)) {
            render(target.bounds, target.region, false);
            previousBounds = target.bounds;
            previousRegion = target.region;
          }
          await new Promise(resolve => setTimeout(resolve, 250));
        }
        if (!tracking.signal.aborted) this.clearMark();
      })().catch(() => { if (!tracking.signal.aborted) this.clearMark(); });
    }
  }

  async illustrate(bounds: Bounds, region: Bounds, diagram: StudyDiagram, reducedMotion: boolean,
    current: () => boolean, playback?: Promise<void>,
    timing?: { startedAt: number; durationMs?: number; previousDiagram?: StudyDiagram }): Promise<void> {
    const target = await this.drawingWindow(bounds, current, !!timing?.previousDiagram);
    if (!target) return;
    const { display, window } = target;
    this.independentDiagram = true;
    this.settleDiagram();
    const cueId = ++this.nextCueId;
    const completion = new Promise<void>(resolve => {
      const timer = setTimeout(() => this.settleDiagram(), 30_000);
      this.pendingDiagram = { cueId, senderId: window.webContents.id, resolve, timer };
    });
    window.webContents.send("tutor:diagram", {
      diagram, reducedMotion, ...timing, cueId,
      x: bounds.x - display.bounds.x + bounds.width * region.x,
      y: bounds.y - display.bounds.y + bounds.height * region.y,
      width: bounds.width * region.width, height: bounds.height * region.height,
    });
    const token = this.drawingToken = Symbol();
    const expire = () => {
      if (this.drawingToken === token) this.markerTimer = setTimeout(() => this.clearMark(), playback ? 5000 : 15_000);
    };
    if (playback) void playback.then(expire);
    else expire();
    await completion;
  }

  clearMark(): void {
    this.settleDiagram();
    this.independentDiagram = false;
    this.drawingToken = undefined;
    this.anchorTracking?.abort();
    this.anchorTracking = undefined;
    clearTimeout(this.markerTimer);
    this.marking = false;
    for (const window of this.windows.values()) {
      if (!window.isDestroyed() && !window.webContents.isLoading()) {
        window.webContents.send("tutor:mark", null);
        window.webContents.send("tutor:diagram", null);
        window.webContents.send("tutor:position", null);
        window.hide();
      }
    }
  }

  clearAnnotation(): void {
    if (!this.independentDiagram) this.clearMark();
  }

  stopCursor(): void {
    clearInterval(this.cursorTimer);
    this.clearMark();
  }

  reset(): void {
    this.stopCursor();
    for (const window of this.windows.values()) if (!window.isDestroyed()) window.destroy();
    this.windows.clear();
  }
}

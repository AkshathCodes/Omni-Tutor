import { BrowserWindow, screen } from "electron";
import path from "node:path";
import type { Bounds, Mark } from "./contracts";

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

export class DesktopOverlay {
  private windows = new Map<number, BrowserWindow>();
  private markerTimer?: NodeJS.Timeout;
  private cursorTimer?: NodeJS.Timeout;
  private marking = false;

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
    this.cursorTimer = setInterval(async () => {
      if (!visible() || quiet()) {
        if (!this.marking) for (const window of this.windows.values()) if (!window.isDestroyed()) window.hide();
        return;
      }
      if (busy || this.marking) return;
      busy = true;
      try {
        const point = screen.getCursorScreenPoint();
        const display = screen.getDisplayNearestPoint(point);
        const window = await this.window(display);
        if (!visible() || quiet() || window.isDestroyed() || this.marking) return;
        for (const [id, other] of this.windows) {
          if (id !== display.id && !other.isDestroyed()) other.hide();
        }
        window.showInactive();
        window.webContents.send("tutor:position", {
          x: point.x - display.bounds.x + 17, y: point.y - display.bounds.y + 21, state: state(),
        });
      } catch {
        // The panel remains usable if an overlay cannot be loaded.
      } finally {
        busy = false;
      }
    }, 33);
  }

  async mark(bounds: Bounds, mark: Mark, reducedMotion: boolean, current: () => boolean): Promise<void> {
    const display = screen.getDisplayMatching(bounds);
    this.clearMark();
    const window = await this.window(display);
    if (window.isDestroyed() || !current()) return;
    this.marking = true;
    for (const [id, other] of this.windows) {
      if (id !== display.id && !other.isDestroyed()) other.hide();
    }
    window.showInactive();
    window.webContents.send("tutor:mark", {
      type: mark.type, label: mark.label, reducedMotion,
      x: bounds.x - display.bounds.x + bounds.width * mark.x,
      y: bounds.y - display.bounds.y + bounds.height * mark.y,
      width: bounds.width * mark.width, height: bounds.height * mark.height,
    });
    this.markerTimer = setTimeout(() => this.clearMark(), 2200);
  }

  clearMark(): void {
    clearTimeout(this.markerTimer);
    this.marking = false;
    for (const window of this.windows.values()) {
      if (!window.isDestroyed() && !window.webContents.isLoading()) {
        window.webContents.send("tutor:mark", null);
        window.webContents.send("tutor:position", null);
        window.hide();
      }
    }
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

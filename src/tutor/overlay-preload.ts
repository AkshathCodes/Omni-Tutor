import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("overlay", Object.freeze({
  onPosition: (listener: (data: unknown) => void) =>
    ipcRenderer.on("tutor:position", (_event, data) => listener(data)),
  onMark: (listener: (data: unknown) => void) =>
    ipcRenderer.on("tutor:mark", (_event, data) => listener(data)),
  onDiagram: (listener: (data: unknown) => void) =>
    ipcRenderer.on("tutor:diagram", (_event, data) => listener(data)),
  diagramFinished: (cueId: number) => {
    if (Number.isSafeInteger(cueId) && cueId >= 0) ipcRenderer.send("tutor:diagram-finished", cueId);
  },
}));

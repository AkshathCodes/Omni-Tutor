import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("tutor", Object.freeze({
  state: () => ipcRenderer.invoke("tutor:state"),
  settings: (input: unknown) => ipcRenderer.invoke("tutor:settings", input),
  account: (action: string) => ipcRenderer.invoke("tutor:account", action),
  models: () => ipcRenderer.invoke("tutor:models"),
  capture: (input: unknown) => ipcRenderer.invoke("tutor:capture", input),
  preview: (id: string) => ipcRenderer.invoke("tutor:preview", id),
  desktopMark: () => ipcRenderer.invoke("tutor:desktopMark"),
  clear: () => ipcRenderer.invoke("tutor:clear"),
  ask: (question: string) => ipcRenderer.invoke("tutor:ask", question),
  nextStudy: () => ipcRenderer.invoke("tutor:next-study"),
  stop: () => ipcRenderer.invoke("tutor:stop"),
  microphone: (enabled: boolean) => ipcRenderer.invoke("tutor:microphone", enabled),
  audioChunk: (audio: ArrayBuffer) => ipcRenderer.send("tutor:audio-chunk", audio),
  transcribe: (audio: ArrayBuffer) => ipcRenderer.invoke("tutor:transcribe", audio),
  session: (action: string, id?: string) => ipcRenderer.invoke("tutor:session", action, id),
  window: (action: string) => ipcRenderer.invoke("tutor:window", action),
  onState: (listener: (state: unknown) => void) => {
    ipcRenderer.on("tutor:state", (_event, state) => listener(state));
  },
  onToken: (listener: (event: unknown) => void) => {
    ipcRenderer.on("tutor:token", (_event, token) => listener(token));
  },
}));

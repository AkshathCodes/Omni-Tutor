import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { defaultSettings, isModel, object, type Message, type Settings } from "./contracts";

export type Session = { id: string; created: number; messages: Message[] };
export type Data = { settings: Settings; recent: Session[]; current?: Session };

export function cleanSettings(input: unknown, previous = defaultSettings): Settings {
  const { theme, provider, mode, model, remember, speak, reducedMotion, fastModel, chatgptModel, cloudConsent } = object(input);
  return {
    theme: theme === "light" || theme === "dark" || theme === "system" ? theme : previous.theme,
    provider: provider === "demo" || provider === "ollama" || provider === "chatgpt" ? provider : previous.provider,
    mode: mode === "fast" || mode === "deep" ? mode : previous.mode,
    model: isModel(model) ? model : previous.model,
    fastModel: isModel(fastModel) ? fastModel : previous.fastModel,
    chatgptModel: isModel(chatgptModel) ? chatgptModel : previous.chatgptModel,
    cloudConsent: typeof cloudConsent === "boolean" ? cloudConsent : previous.cloudConsent,
    speak: typeof speak === "boolean" ? speak : previous.speak,
    remember: typeof remember === "boolean" ? remember : previous.remember,
    reducedMotion: typeof reducedMotion === "boolean" ? reducedMotion : previous.reducedMotion,
  };
}

function cleanSession(value: unknown): Session | undefined {
  const { id, created, messages } = object(value);
  if (typeof id !== "string" || !/^[a-z\d-]{1,80}$/i.test(id) || typeof created !== "number" ||
      !Number.isFinite(created) || !Array.isArray(messages)) return undefined;
  return {
    id, created, messages: messages.slice(-60).flatMap(input => {
      const { role, content } = object(input);
      return (role === "user" || role === "assistant") && typeof content === "string"
        ? [{ role, content: content.slice(0, 30_000) }] : [];
    }),
  };
}

export function loadData(filename: string): Data {
  try {
    const { settings: input, recent, current } = object(JSON.parse(readFileSync(filename, "utf8")));
    const settings = cleanSettings(input);
    if (!settings.remember) return { settings, recent: [] };
    return { settings, current: cleanSession(current),
      recent: Array.isArray(recent) ? recent.slice(0, 24).flatMap(value => cleanSession(value) ?? []) : [] };
  } catch {
    return { settings: { ...defaultSettings }, recent: [] };
  }
}

export function saveData(filename: string, data: Data): void {
  const saved = data.settings.remember ? data : { settings: data.settings, recent: [] };
  const staging = filename + ".tmp";
  writeFileSync(staging, JSON.stringify(saved), { mode: 0o600 });
  renameSync(staging, filename);
}

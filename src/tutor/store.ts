import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { defaultSettings, isModel, object, type Message, type Settings } from "./contracts";

export type Session = { id: string; created: number; messages: Message[] };
export type Data = { settings: Settings; recent: Session[]; current?: Session };
type HistoryCipher = { encrypt(value: string): string; decrypt(value: string): string };

export function cleanSettings(input: unknown, previous = defaultSettings): Settings {
  const { theme, provider, route, mode, model, remember, speak, reducedMotion, fastModel, chatgptModel, cloudConsent, backgroundConsent } = object(input);
  return {
    theme: theme === "light" || theme === "dark" || theme === "system" ? theme : previous.theme,
    provider: provider === "demo" || provider === "ollama" ? provider : previous.provider,
    route: route === "local" || route === "frontier" ? route :
      mode === "deep" && cloudConsent === true ? "frontier" : previous.route,
    model: route === undefined && mode === "fast" && isModel(fastModel) ? fastModel : isModel(model) ? model : previous.model,
    chatgptModel: isModel(chatgptModel) ? chatgptModel : previous.chatgptModel,
    cloudConsent: typeof cloudConsent === "boolean" ? cloudConsent : previous.cloudConsent,
    backgroundConsent: typeof backgroundConsent === "boolean" ? backgroundConsent : previous.backgroundConsent,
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

export function loadData(filename: string, cipher: HistoryCipher): Data {
  try {
    const saved = object(JSON.parse(readFileSync(filename, "utf8")));
    const settings = cleanSettings(saved.settings);
    if (!settings.remember) return { settings, recent: [] };
    const { recent, current } = typeof saved.history === "string"
      ? object(JSON.parse(cipher.decrypt(saved.history))) : saved;
    return { settings, current: cleanSession(current),
      recent: Array.isArray(recent) ? recent.slice(0, 24).flatMap(value => cleanSession(value) ?? []) : [] };
  } catch {
    return { settings: { ...defaultSettings }, recent: [] };
  }
}

export function saveData(filename: string, data: Data, cipher: HistoryCipher): void {
  const saved = data.settings.remember
    ? { settings: data.settings, history: cipher.encrypt(JSON.stringify({ recent: data.recent, current: data.current })) }
    : { settings: data.settings, recent: [] };
  const staging = filename + ".tmp";
  writeFileSync(staging, JSON.stringify(saved), { mode: 0o600 });
  renameSync(staging, filename);
}

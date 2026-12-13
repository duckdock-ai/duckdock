const KEPT = 20;
const logs = new Map<string, { at: number; text: string }[]>();
export function notePlugin(plugin: string, text: string): void {
  const list = logs.get(plugin) ?? [];
  list.push({ at: Date.now(), text });
  logs.set(plugin, list.slice(-KEPT));
}
export const pluginLog = (plugin: string) => logs.get(plugin) ?? [];

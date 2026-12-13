import { useEffect } from 'react';
import type { PluginShown } from '../platform/api';
import { failed, forget, LOAD_FAILED, NO_REGISTER, registered } from './registry';

const MARK = 'data-duckdock-plugin';
const loaded = new Map<string, string>();

function remove(plugin: string): void {
  for (const element of document.querySelectorAll(`[${MARK}="${plugin}"]`)) element.remove();
  loaded.delete(plugin);
  forget(plugin);
}

function inject(plugin: string, entry: string, css: string | undefined): void {
  if (css) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = css;
    link.setAttribute(MARK, plugin);
    document.head.appendChild(link);
  }
  const script = document.createElement('script');
  script.src = entry;
  script.async = true;
  script.setAttribute(MARK, plugin);
  script.onerror = () => failed(plugin, LOAD_FAILED);
  script.onload = () => queueMicrotask(() => { if (!registered(plugin)) failed(plugin, NO_REGISTER); });
  document.body.appendChild(script);
  loaded.set(plugin, entry);
}

export function usePluginUi(plugins: PluginShown[]): void {
  useEffect(() => {
    const wanted = new Map(plugins.flatMap((p) => (p.ui?.entry ? [[p.id, p.ui] as const] : [])));
    for (const plugin of [...loaded.keys()]) if (wanted.get(plugin)?.entry !== loaded.get(plugin)) remove(plugin);
    for (const [plugin, ui] of wanted) if (!loaded.has(plugin)) inject(plugin, ui.entry, ui.css);
  }, [plugins]);
}

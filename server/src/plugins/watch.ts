import { mkdirSync, watch, type FSWatcher } from 'node:fs';
import { sep } from 'node:path';
import { announce } from '../platform/bus.js';
import { loadPlugins, pluginsDir } from './folder.js';
import { reloaded } from './manage.js';
import { pluginNamed } from './host.js';

const SETTLE_MS = 400;

export function watchPlugins(): FSWatcher {
  const dir = pluginsDir();
  mkdirSync(dir, { recursive: true });
  const touched = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settle = async () => {
    const ids = [...touched];
    touched.clear();
    await loadPlugins();
    for (const id of ids) if (pluginNamed(id)?.state === 'on') await reloaded(id).catch(() => undefined);
    announce({ type: 'state' });
  };
  return watch(dir, { recursive: true }, (_event, file) => {
    const top = file ? String(file).split(sep)[0] : '';
    if (top && !top.startsWith('.')) touched.add(top);
    clearTimeout(timer);
    timer = setTimeout(() => { void settle(); }, SETTLE_MS);
  });
}

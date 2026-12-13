import { mkdirSync, readdirSync, statSync, watch, type FSWatcher } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { announce } from '../platform/bus.js';
import { loadPlugins, pluginsDir } from './folder.js';
import { reloaded } from './manage.js';
import { pluginNamed } from './host.js';

const SETTLE_MS = 400;

const isFolder = (path: string) => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
const isGone = (e: unknown) => e instanceof Error && 'code' in e && e.code === 'ENOENT';

function watchTree(root: string, changed: (path: string) => void) {
  const watchers = new Map<string, FSWatcher>();
  const forget = (folder: string) => {
    for (const [path, watcher] of watchers) if (path === folder || path.startsWith(`${folder}${sep}`)) { watcher.close(); watchers.delete(path); }
  };
  const follow = (folder: string) => {
    if (watchers.has(folder) || !isFolder(folder)) return;
    try {
      const watcher = watch(folder, (_event, file) => {
        const path = file ? join(folder, String(file)) : folder;
        changed(relative(root, path));
        if (isFolder(path)) follow(path);
        else forget(path);
      });
      watcher.on('error', () => forget(folder));
      watchers.set(folder, watcher);
      for (const entry of readdirSync(folder, { withFileTypes: true })) if (entry.isDirectory()) follow(join(folder, entry.name));
    } catch (e) {
      if (!isGone(e)) throw e;
      forget(folder);
    }
  };
  follow(root);
}

export function watchPlugins() {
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
  return watchTree(dir, (path) => {
    const top = path.split(sep)[0] ?? '';
    if (top && !top.startsWith('.')) touched.add(top);
    clearTimeout(timer);
    timer = setTimeout(() => { void settle(); }, SETTLE_MS);
  });
}

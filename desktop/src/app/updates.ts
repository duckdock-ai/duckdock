import { app, shell } from 'electron';
import { autoUpdater, type UpdateInfo } from 'electron-updater';
import type { UpdateState } from './bridge.js';
import { updateFeed } from './config.js';

const DISK_IMAGE = /\.dmg$/;
const installsItself = process.platform !== 'darwin';

let state: UpdateState = { kind: 'idle' };
const listeners = new Set<(next: UpdateState) => void>();

function set(next: UpdateState) {
  state = next;
  for (const listener of listeners) listener(next);
}

function downloadOf(info: UpdateInfo, feed: string): string {
  const file = info.files.find((entry) => DISK_IMAGE.test(entry.url))?.url ?? info.path;
  return new URL(file, feed.endsWith('/') ? feed : `${feed}/`).toString();
}

const configured = () => app.isPackaged && updateFeed() !== '';

export function watchUpdates(listener: (next: UpdateState) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const updateState = (): UpdateState => state;

export function setUpUpdates() {
  if (!configured()) { set({ kind: 'unconfigured' }); return; }
  const feed = updateFeed();
  autoUpdater.setFeedURL({ provider: 'generic', url: feed });
  autoUpdater.autoDownload = installsItself;
  autoUpdater.autoInstallOnAppQuit = installsItself;
  autoUpdater.on('checking-for-update', () => set({ kind: 'checking' }));
  autoUpdater.on('update-not-available', () => set({ kind: 'current', version: app.getVersion() }));
  autoUpdater.on('update-available', (info: UpdateInfo) => set(installsItself ? { kind: 'downloading', version: info.version, percent: 0 } : { kind: 'available', version: info.version, download: downloadOf(info, feed) }));
  autoUpdater.on('download-progress', (progress: { percent: number }) => { if (state.kind === 'downloading') set({ ...state, percent: Math.round(progress.percent) }); });
  autoUpdater.on('update-downloaded', (info: UpdateInfo) => set({ kind: 'ready', version: info.version }));
  autoUpdater.on('error', (error: Error) => set({ kind: 'failed', message: error.message }));
}

export async function checkUpdates(): Promise<UpdateState> {
  if (!configured()) return state;
  try { await autoUpdater.checkForUpdates(); } catch (error) { set({ kind: 'failed', message: error instanceof Error ? error.message : String(error) }); }
  return state;
}

export async function applyUpdate(): Promise<void> {
  if (state.kind === 'available') await shell.openExternal(state.download);
  else if (state.kind === 'ready') autoUpdater.quitAndInstall();
}

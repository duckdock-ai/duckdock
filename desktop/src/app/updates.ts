import { app } from 'electron';
import { autoUpdater, type UpdateInfo } from 'electron-updater';
import type { UpdatePreferences, UpdateState } from './bridge.js';
import { updateFeed } from './config.js';
import { openOutside } from './outside.js';
import type { DesktopLog } from './endings.js';
import { UPDATE_CHECK_INTERVAL_MS, UPDATE_START_DELAY_MS, UpdatePreferencesShape, checkAllowed, downloadOf, feedLine, nextUpdateState, passiveCheckWanted, updateLogLine, updaterChannelOf, type UpdateEvent } from './updatePlan.js';

const installsItself = process.platform !== 'darwin';

let state: UpdateState = { kind: 'idle' };
let preferences: UpdatePreferences | null = null;
let lastCheckedAt: number | null = null;
let log: DesktopLog = () => {};
const listeners = new Set<(next: UpdateState) => void>();

function set(next: UpdateState) {
  if (next === state) return;
  state = next;
  for (const listener of listeners) listener(next);
}

function happen(event: UpdateEvent) {
  const line = updateLogLine(event);
  if (line) log(line);
  set(nextUpdateState(state, event, installsItself));
}

export function watchUpdates(listener: (next: UpdateState) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const updateState = (): UpdateState => state;

export function setUpUpdates(desktopLog: DesktopLog) {
  log = desktopLog;
  if (!app.isPackaged) { set({ kind: 'unconfigured' }); return; }
  const feed = updateFeed();
  log(feedLine(feed));
  autoUpdater.setFeedURL(feed);
  autoUpdater.autoDownload = installsItself;
  autoUpdater.autoInstallOnAppQuit = installsItself;
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.on('checking-for-update', () => happen({ kind: 'checking' }));
  autoUpdater.on('update-not-available', () => happen({ kind: 'none', version: app.getVersion(), at: Date.now() }));
  autoUpdater.on('update-available', (info: UpdateInfo) => happen({ kind: 'found', version: info.version, download: downloadOf(feed, info) }));
  autoUpdater.on('download-progress', (progress: { percent: number }) => happen({ kind: 'progress', percent: progress.percent }));
  autoUpdater.on('update-downloaded', (info: UpdateInfo) => happen({ kind: 'downloaded', version: info.version }));
  autoUpdater.on('error', (error: Error) => happen({ kind: 'error', message: error.stack ?? error.message }));
}

export async function checkUpdates(): Promise<UpdateState> {
  if (!checkAllowed(state)) return state;
  lastCheckedAt = Date.now();
  try { await autoUpdater.checkForUpdates(); } catch (error) { if (state.kind !== 'failed') happen({ kind: 'error', message: error instanceof Error ? error.stack ?? error.message : String(error) }); }
  return state;
}

function checkWhenDue() {
  if (passiveCheckWanted(preferences, lastCheckedAt, Date.now())) void checkUpdates();
}

function schedulePassiveChecks() {
  setTimeout(checkWhenDue, UPDATE_START_DELAY_MS);
  setInterval(checkWhenDue, UPDATE_CHECK_INTERVAL_MS);
  app.on('browser-window-focus', checkWhenDue);
}

export function configureUpdates(input: unknown) {
  const next = UpdatePreferencesShape.parse(input);
  const before = preferences;
  preferences = next;
  if (state.kind === 'unconfigured') return;
  const { allowPrerelease, channel } = updaterChannelOf(next);
  autoUpdater.channel = channel;
  autoUpdater.allowPrerelease = allowPrerelease;
  autoUpdater.allowDowngrade = false;
  if (!before) { schedulePassiveChecks(); return; }
  if (before.preview !== next.preview) void checkUpdates();
  else if (!before.automatic && next.automatic) checkWhenDue();
}

export async function applyUpdate(handOff: () => void): Promise<void> {
  if (state.kind === 'available') await openOutside(state.download);
  else if (state.kind === 'ready') { handOff(); autoUpdater.quitAndInstall(); }
}

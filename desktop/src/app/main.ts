import { BrowserWindow, app, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { CHANNELS, desktopPlatform, titleBarOf, type UpdateState } from './bridge.js';
import { PROTOCOL, dataFolder, serverLaunch } from './config.js';
import { t } from './i18n.js';
import { ServerStartFailed, startServer, type RunningServer } from './serverProcess.js';
import { loginShellPath } from './shellPath.js';
import { createTray } from './tray.js';
import { applyUpdate, checkUpdates, setUpUpdates, updateState, watchUpdates } from './updates.js';
import { openWindow, paintTitleBar, showPath, titleBarNow, type WindowHost } from './window.js';
import { z } from 'zod';

const LINK_PREFIX = `${PROTOCOL}://`;
const HOME_PATH = '/';
const FAILED_EXIT = 1;

let server: RunningServer | null = null;
let window: BrowserWindow | null = null;
let quitting = false;
let pendingPath = HOME_PATH;
const announced = new Set<string>();
const CSS_COLOR = z.string().regex(/^(#[0-9a-f]{3,8}|rgba?\([0-9.,%\s/]+\))$/i);
const BarColors = z.object({ color: CSS_COLOR, symbolColor: CSS_COLOR });

function pathOfLink(link: string): string {
  try {
    const url = new URL(link);
    const rest = url.pathname === HOME_PATH ? '' : url.pathname;
    return url.host ? `/${url.host}${rest}${url.search}` : `${rest || HOME_PATH}${url.search}`;
  } catch { return HOME_PATH; }
}

const linkIn = (argv: string[]) => argv.find((arg) => arg.startsWith(LINK_PREFIX));

function host(running: RunningServer): WindowHost {
  return { url: running.url, keepRunning: () => !quitting };
}

function show(path: string) {
  if (!server) { pendingPath = path; return; }
  if (process.platform === 'darwin') void app.dock?.show();
  if (!window || window.isDestroyed()) { window = openWindow(host(server), path); window.on('hide', hidden); return; }
  showPath(window, host(server), path);
}

function hidden() {
  if (process.platform === 'darwin') app.dock?.hide();
}

function fromInterface(event: IpcMainInvokeEvent): boolean {
  return server !== null && event.senderFrame?.origin === new URL(server.url).origin;
}

function answerInterface() {
  const guarded = <T>(channel: string, answer: (input: unknown) => T | Promise<T>) => ipcMain.handle(channel, (event, input: unknown) => {
    if (!fromInterface(event)) throw new Error('Only the DuckDock interface may call the desktop bridge.');
    return answer(input);
  });
  guarded(CHANNELS.titleBarColors, (input) => { if (window && !window.isDestroyed()) paintTitleBar(window, BarColors.parse(input)); });
  guarded(CHANNELS.titleBarState, () => (window && !window.isDestroyed() ? titleBarNow(window) : titleBarOf(desktopPlatform(process.platform))));
  guarded(CHANNELS.version, () => app.getVersion());
  guarded(CHANNELS.updateState, updateState);
  guarded(CHANNELS.updateCheck, checkUpdates);
  guarded(CHANNELS.updateApply, applyUpdate);
  guarded(CHANNELS.chooseFolder, async () => {
    const options = { title: t().chooseFolder, properties: ['openDirectory' as const, 'createDirectory' as const] };
    const picked = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
    return picked.canceled ? null : picked.filePaths[0] ?? null;
  });
}

async function announce(state: UpdateState) {
  window?.webContents.send(CHANNELS.updateChanged, state);
  if ((state.kind !== 'available' && state.kind !== 'ready') || announced.has(`${state.kind}:${state.version}`)) return;
  announced.add(`${state.kind}:${state.version}`);
  const text = t();
  const detail = state.kind === 'available' ? text.updateAvailableDetail(state.version) : text.updateReadyDetail(state.version);
  const act = state.kind === 'available' ? text.download : text.restart;
  const { response } = await dialog.showMessageBox({ type: 'info', message: text.updateAvailableTitle, detail, buttons: [act, text.later], defaultId: 0, cancelId: 1 });
  if (response === 0) await applyUpdate();
}

function quit() {
  quitting = true;
  app.quit();
}

async function stopServerThenQuit(event: Electron.Event) {
  quitting = true;
  if (!server) return;
  event.preventDefault();
  const running = server;
  server = null;
  await running.stop();
  app.quit();
}

async function start() {
  answerInterface();
  setUpUpdates();
  const refreshTray = createTray({ open: () => show(HOME_PATH), check: () => void checkUpdates(), apply: () => void applyUpdate(), quit });
  refreshTray(updateState());
  watchUpdates((state) => { refreshTray(state); void announce(state); });
  try {
    server = await startServer({ launch: serverLaunch(), home: dataFolder(), path: await loginShellPath() });
  } catch (error) {
    if (!(error instanceof ServerStartFailed)) throw error;
    dialog.showErrorBox(t().serverFailedTitle, t().serverFailedDetail(error.log));
    app.exit(FAILED_EXIT);
    return;
  }
  show(pendingPath);
  void checkUpdates();
}

function run() {
  if (app.isPackaged) app.setAsDefaultProtocolClient(PROTOCOL);
  const link = linkIn(process.argv);
  if (link) pendingPath = pathOfLink(link);
  app.on('second-instance', (_event, argv) => { const opened = linkIn(argv); show(opened ? pathOfLink(opened) : HOME_PATH); });
  app.on('open-url', (event, url) => { event.preventDefault(); show(pathOfLink(url)); });
  app.on('activate', () => show(HOME_PATH));
  app.on('window-all-closed', () => undefined);
  app.on('before-quit', (event) => void stopServerThenQuit(event));
  void app.whenReady().then(start);
}

if (app.requestSingleInstanceLock()) run();
else app.quit();

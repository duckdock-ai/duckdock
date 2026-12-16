import { BrowserWindow, app, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron';
import { join } from 'node:path';
import { CHANNELS, desktopPlatform, titleBarOf, type UpdateState } from './bridge.js';
import { openOutside } from './outside.js';
import { PROTOCOL, dataFolder, serverLaunch } from './config.js';
import { LOGS_FOLDER, QUIT_ARGUMENT, WINDOW_OPENED, describeError, desktopLog } from './endings.js';
import { t } from './i18n.js';
import { QUIT_ANYWAY, activeWork, createQuitFlow, quitPromptFor } from './quitGuard.js';
import { ServerStartFailed, startServer, type RunningServer } from './serverProcess.js';
import { loginShellPath } from './shellPath.js';
import { RELEASES_PAGE, startFailureNotice, type StartFailure } from './startFailure.js';
import { stoppedPage } from './stoppedPage.js';
import { signInWindows } from './signIn.js';
import { createTray } from './tray.js';
import { applyUpdate, checkUpdates, configureUpdates, setUpUpdates, updateState, watchUpdates } from './updates.js';
import { openWindow, paintTitleBar, showWindow, titleBarNow, type WindowHost } from './window.js';
import { z } from 'zod';

const LINK_PREFIX = `${PROTOCOL}://`;
const HOME_PATH = '/';
const FAILED_EXIT = 1;
const ASKED_QUIT = 'asked by the app menu, the system or an update';

let server: RunningServer | null = null;
let starting: Promise<RunningServer> | null = null;
let stoppedLog: string | null = null;
let window: BrowserWindow | null = null;
let quitting = false;
let handingOff = false;
let pendingPath = HOME_PATH;
let quitReason = ASKED_QUIT;
let quitRecorded = false;
const log = desktopLog(dataFolder());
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

const host: WindowHost = {
  origin: () => (server ? new URL(server.url).origin : null),
  keepRunning: () => !quitting && !handingOff,
};

const liveWindow = () => (window && !window.isDestroyed() ? window : null);

function show(path: string) {
  const running = server;
  if (!running && stoppedLog === null) { pendingPath = path; return; }
  const shown = liveWindow();
  if (!shown) {
    window = openWindow(host, running ? new URL(path, running.url).toString() : stoppedPage(t(), stoppedLog ?? ''));
    log(`${WINDOW_OPENED} ${running ? 'on the interface' : 'on the page about the stopped server'}`);
    return;
  }
  showWindow(shown, running && path !== HOME_PATH ? new URL(path, running.url).toString() : null);
}

function showStopped(tail: string) {
  stoppedLog = tail;
  void liveWindow()?.loadURL(stoppedPage(t(), tail));
}

function launch(): Promise<RunningServer> {
  const home = dataFolder();
  const started = (async () => startServer({ launch: serverLaunch(), home, path: await loginShellPath(), log, admit: (url) => signInWindows(url, home), exited: serverExited }))();
  starting = started;
  void started.then(() => undefined, () => undefined).finally(() => { if (starting === started) starting = null; });
  return started;
}

function serverExited(code: number | null, signal: NodeJS.Signals | null) {
  log(`server exited: code ${code}, signal ${signal}`);
  const gone = server;
  if (quitting || !gone) return;
  server = null;
  log('the server stopped while DuckDock was running; the window offers a restart');
  showStopped(gone.logTail());
}

const failureLog = (error: unknown) => (error instanceof ServerStartFailed ? error.log : describeError(error));
const startFailureOf = (error: unknown): StartFailure => ({ newerData: error instanceof ServerStartFailed && error.newerData, log: failureLog(error) });

async function tellStartFailed(failure: StartFailure) {
  let withDetails = false;
  for (;;) {
    const notice = startFailureNotice(t(), failure, withDetails);
    const quitAt = notice.actions.findIndex((action) => action.kind === 'quit');
    const { response } = await dialog.showMessageBox({ type: 'error', title: t().serverFailedTitle, message: notice.message, detail: notice.detail, buttons: notice.actions.map((action) => action.label), defaultId: 0, cancelId: quitAt, noLink: true });
    const chosen = notice.actions[response]?.kind ?? 'quit';
    if (chosen === 'releases') await openOutside(RELEASES_PAGE);
    if (chosen !== 'details') return;
    withDetails = true;
  }
}

async function restartServer() {
  if (server || starting || quitting) return;
  log('restarting the server, asked on the page about the stopped server');
  try {
    const running = await launch();
    if (quitting) return;
    server = running;
    stoppedLog = null;
    log(`server restarted on ${running.url}`);
    void liveWindow()?.loadURL(new URL(HOME_PATH, running.url).toString());
  } catch (error) {
    const failure = failureLog(error);
    log(`the server did not restart\n${failure}`);
    showStopped(failure);
  }
}

function fromInterface(event: IpcMainInvokeEvent): boolean {
  return server !== null && event.senderFrame?.origin === new URL(server.url).origin;
}

const fromStoppedPage = (event: IpcMainInvokeEvent) => stoppedLog !== null && event.sender === liveWindow()?.webContents;

function answerInterface() {
  const guardedBy = (allowed: (event: IpcMainInvokeEvent) => boolean) => <T>(channel: string, answer: (input: unknown) => T | Promise<T>) => ipcMain.handle(channel, (event, input: unknown) => {
    if (!allowed(event)) throw new Error('Only the DuckDock interface may call the desktop bridge.');
    return answer(input);
  });
  const guarded = guardedBy(fromInterface);
  guarded(CHANNELS.titleBarColors, (input) => { const shown = liveWindow(); if (shown) paintTitleBar(shown, BarColors.parse(input)); });
  guarded(CHANNELS.titleBarState, () => { const shown = liveWindow(); return shown ? titleBarNow(shown) : titleBarOf(desktopPlatform(process.platform)); });
  guarded(CHANNELS.version, () => app.getVersion());
  guarded(CHANNELS.updateState, updateState);
  guarded(CHANNELS.updateCheck, checkUpdates);
  guarded(CHANNELS.updateApply, applyUpdateNow);
  guarded(CHANNELS.updateConfigure, configureUpdates);
  guarded(CHANNELS.chooseFolder, async () => {
    const options = { title: t().chooseFolder, properties: ['openDirectory' as const, 'createDirectory' as const] };
    const picked = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
    return picked.canceled ? null : picked.filePaths[0] ?? null;
  });
  const stoppedGuarded = guardedBy(fromStoppedPage);
  stoppedGuarded(CHANNELS.serverRestart, restartServer);
  stoppedGuarded(CHANNELS.serverOpenLog, async () => { await shell.openPath(join(dataFolder(), LOGS_FOLDER)); });
}

function announce(state: UpdateState) {
  liveWindow()?.webContents.send(CHANNELS.updateChanged, state);
}

function handOff() {
  handingOff = true;
  quitReason = 'an update installs';
}

const applyUpdateNow = () => applyUpdate(handOff);

function quit() {
  quitReason = 'Quit in the menu bar or tray menu';
  app.quit();
}

function recordQuit() {
  if (quitRecorded) return;
  quitRecorded = true;
  log(`quitting: ${quitReason}`);
}

async function workNow(running: RunningServer) {
  try { return await activeWork(running.url, dataFolder()); }
  catch (error) { log(`quit: could not ask the server what is running (${describeError(error)}); quitting`); return null; }
}

async function askBeforeQuit(): Promise<boolean> {
  const running = server;
  const work = running ? await workNow(running) : null;
  if (!work) return true;
  const prompt = quitPromptFor(work, t());
  if (!prompt) return true;
  log(`quit held: ${work.tasks.length} task runs and ${work.lead_turns} lead answers are running; asking the person`);
  show(HOME_PATH);
  const options = { type: 'question' as const, buttons: [...prompt.buttons], cancelId: 0, defaultId: 0, message: prompt.message, detail: prompt.detail };
  const parent = liveWindow();
  const { response } = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options);
  return response === QUIT_ANYWAY;
}

async function stopServer() {
  const launched = starting ? await starting.catch(() => null) : null;
  const running = server ?? launched;
  server = null;
  await running?.stop();
}

const quitFlow = createQuitFlow({
  serverUp: () => server !== null || starting !== null,
  handingOff: () => handingOff,
  ask: askBeforeQuit,
  decided: () => { quitting = true; recordQuit(); },
  kept: () => { log(`quit called off (${quitReason}): the person kept DuckDock running`); quitReason = ASKED_QUIT; },
  stop: stopServer,
  finalQuit: () => app.quit(),
});

async function start() {
  answerInterface();
  setUpUpdates(log);
  const refreshTray = createTray({ open: () => show(HOME_PATH), check: () => void checkUpdates(), apply: () => void applyUpdateNow(), quit });
  refreshTray(updateState());
  watchUpdates((state) => { refreshTray(state); announce(state); });
  let running: RunningServer;
  try {
    running = await launch();
  } catch (error) {
    const failure = startFailureOf(error);
    log(`exiting with code ${FAILED_EXIT}: the server did not start${failure.newerData ? ': the data folder was written by a newer DuckDock' : ''}\n${failure.log}`);
    if (!quitting) await tellStartFailed(failure);
    app.exit(FAILED_EXIT);
    return;
  }
  if (quitting) return;
  server = running;
  show(pendingPath);
}

function recordEndings() {
  log(`started: version ${app.getVersion()}, process ${process.pid}`);
  process.on('uncaughtExceptionMonitor', (error, origin) => log(`${origin}: ${describeError(error)}`));
  process.on('unhandledRejection', (reason) => log(`unhandled rejection: ${describeError(reason)}`));
  process.on('exit', (code) => log(`exited: code ${code}`));
  app.on('window-all-closed', () => log('all windows closed; DuckDock keeps running'));
  app.on('will-quit', () => log('will quit'));
  app.on('quit', (_event, code) => log(`quit: code ${code}`));
  app.on('render-process-gone', (_event, _contents, details) => log(`window process gone: ${details.reason}, code ${details.exitCode}`));
  app.on('child-process-gone', (_event, details) => log(`${details.type} process gone: ${details.reason}, code ${details.exitCode}`));
}

function run() {
  recordEndings();
  if (process.argv.includes(QUIT_ARGUMENT)) { log('asked to quit with nothing running; this copy quits'); app.quit(); return; }
  if (app.isPackaged) app.setAsDefaultProtocolClient(PROTOCOL);
  const link = linkIn(process.argv);
  if (link) pendingPath = pathOfLink(link);
  app.on('second-instance', (_event, argv) => {
    if (argv.includes(QUIT_ARGUMENT)) { quitReason = `${QUIT_ARGUMENT} given to another copy`; app.quit(); return; }
    const opened = linkIn(argv);
    show(opened ? pathOfLink(opened) : HOME_PATH);
  });
  app.on('open-url', (event, url) => { event.preventDefault(); show(pathOfLink(url)); });
  app.on('activate', () => show(HOME_PATH));
  app.on('before-quit', quitFlow);
  void app.whenReady().then(start);
}

if (app.requestSingleInstanceLock()) run();
else {
  log('another copy is running; this one hands over and quits');
  app.quit();
}

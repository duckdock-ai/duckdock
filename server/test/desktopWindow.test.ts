import { expect, mock, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHANNELS } from '../../desktop/src/app/bridge.js';
import { DESKTOP_LOG, LOGS_FOLDER } from '../../desktop/src/app/endings.js';
import { PORT_FILE } from '../../desktop/src/app/serverPort.js';
import { until } from './kit/wait.js';

interface MenuItem { label?: string; click?: () => void }
interface QuitEvent { prevented: boolean; preventDefault: () => void }
interface MessageBox { message: string; detail: string; buttons: string[] }
type Handler = (event: { sender: unknown; senderFrame?: { origin: string } }, input?: unknown) => unknown;

const STATE_WITHIN_MS = 15_000;
const KEEP_RUNNING = 0;
const home = process.env.DUCKDOCK_HOME;
if (!home) throw new Error('the test preload sets DUCKDOCK_HOME');
const workFile = join(home, 'desktop-fake-work.json');
const pidFile = join(home, 'desktop-fake-server.pid');

const dock = { shown: 0, hidden: 0, show: async () => { dock.shown += 1; }, hide: () => { dock.hidden += 1; } };
const menus: MenuItem[][] = [];
const handlers = new Map<string, Handler>();
const asked: MessageBox[] = [];
const answers: number[] = [];
const openedPaths: string[] = [];
const openedOutside: string[] = [];
let openHandler: ((details: { url: string }) => { action: string }) | null = null;
const quitEvents: QuitEvent[] = [];
const cookies: { url: string; name: string; value: string; httpOnly?: boolean; sameSite?: string }[] = [];

class FakeWindow extends EventEmitter {
  static made: FakeWindow[] = [];
  minimized = false;
  visible = false;
  loaded: string[] = [];
  webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler: (handler: typeof openHandler) => { openHandler = handler; }, send: () => undefined });
  constructor() { super(); FakeWindow.made.push(this); }
  loadURL(url: string) { this.loaded.push(url); return Promise.resolve(); }
  show() { this.visible = true; this.emit('show'); }
  hide() { this.visible = false; this.emit('hide'); }
  minimize() { this.minimized = true; this.emit('minimize'); this.emit('hide'); }
  restore() { this.minimized = false; this.emit('restore'); }
  focus() { this.emit('focus'); }
  isMinimized() { return this.minimized; }
  isDestroyed() { return false; }
  isFullScreen() { return false; }
}

const quitEvent = (): QuitEvent => ({ prevented: false, preventDefault() { this.prevented = true; } });

const app = Object.assign(new EventEmitter(), {
  dock,
  isPackaged: false,
  requestSingleInstanceLock: () => true,
  whenReady: () => Promise.resolve(),
  getVersion: () => '0.0.0',
  getLocale: () => 'en',
  getAppPath: () => import.meta.dir,
  getPath: () => import.meta.dir,
  quit: () => { const event = quitEvent(); quitEvents.push(event); app.emit('before-quit', event); },
  exit: () => undefined,
});

mock.module('electron', () => ({
  BrowserWindow: FakeWindow,
  app,
  dialog: {
    showErrorBox: () => undefined,
    showMessageBox: async (_parent: unknown, box: MessageBox) => { asked.push(box); return { response: answers.shift() ?? KEEP_RUNNING }; },
  },
  ipcMain: { handle: (channel: string, handler: Handler) => { handlers.set(channel, handler); } },
  Menu: { buildFromTemplate: (items: MenuItem[]) => { menus.push(items); return items; } },
  Tray: class { setToolTip() {} on() {} setContextMenu() {} },
  nativeImage: { createFromPath: () => ({}) },
  nativeTheme: { shouldUseDarkColors: false },
  session: { defaultSession: { cookies: { set: async (cookie: (typeof cookies)[number]) => { cookies.push(cookie); } } } },
  shell: { openExternal: async (url: string) => { openedOutside.push(url); }, openPath: async (path: string) => { openedPaths.push(path); return ''; } },
}));
mock.module('electron-updater', () => ({ autoUpdater: new EventEmitter() }));
mock.module('../../desktop/src/app/shellPath.js', () => ({ loginShellPath: async () => process.env.PATH }));

const desktopLog = () => readFileSync(join(home, LOGS_FOLDER, DESKTOP_LOG), 'utf8');
const serverPid = () => Number(readFileSync(pidFile, 'utf8'));
const storedPort = () => Number(JSON.parse(readFileSync(join(home, PORT_FILE), 'utf8')).port);
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

Object.assign(process.env, {
  DUCKDOCK_DESKTOP_BUN: process.execPath,
  DUCKDOCK_DESKTOP_ENTRY: join(import.meta.dir, 'kit', 'desktopFakeServer.ts'),
  DUCKDOCK_DESKTOP_WEB_DIST: 'web',
  DUCKDOCK_FAKE_WORK: workFile,
  DUCKDOCK_FAKE_PID: pidFile,
});
const PROCESS_EVENTS = ['unhandledRejection', 'uncaughtExceptionMonitor', 'exit'] as const;
const before = new Map(PROCESS_EVENTS.map((name) => [name, process.listeners(name)]));
await import('../../desktop/src/app/main.js');
for (const name of PROCESS_EVENTS) for (const listener of process.listeners(name)) if (!before.get(name)?.includes(listener)) process.off(name, listener);

const opened = () => until(async () => FakeWindow.made[0], STATE_WITHIN_MS, 'the window');
const lastLoaded = (window: FakeWindow) => window.loaded.at(-1) ?? '';
const stoppedPageShown = (window: FakeWindow) => until(async () => (lastLoaded(window).startsWith('data:text/html') ? decodeURIComponent(lastLoaded(window)) : undefined), STATE_WITHIN_MS, 'the page about the stopped server');
const trayQuit = () => menus.at(-1)?.find((item) => item.label === 'Quit DuckDock')?.click?.();

test('the window is signed in with a browser credential, not the key, before the page loads', async () => {
  const window = await opened();
  const cookie = cookies.at(-1);
  expect(cookie).toMatchObject({ name: 'duckdock_local', value: 'browser-credential-of-the-fake', httpOnly: true, sameSite: 'strict' });
  expect(cookie?.value).not.toBe(readFileSync(join(home, 'local.key'), 'utf8').trim());
  expect(lastLoaded(window).startsWith(cookie?.url ?? '-')).toBe(true);
});

test('minimising the window keeps DuckDock in the Dock, though macOS reports the window hidden', async () => {
  const window = await opened();
  dock.hidden = 0;
  window.minimize();
  window.emit('hide');
  window.emit('blur');
  expect(dock.hidden).toBe(0);
  app.emit('activate');
  expect(window.isMinimized()).toBe(false);
  expect(window.visible).toBe(true);
});

test('closing the window puts DuckDock away to the menu bar, and opening it brings the Dock icon back', async () => {
  const window = await opened();
  dock.hidden = 0;
  dock.shown = 0;
  let prevented = false;
  window.emit('close', { preventDefault: () => { prevented = true; } });
  expect(prevented).toBe(true);
  expect(window.visible).toBe(false);
  expect(dock.hidden).toBe(1);
  app.emit('activate');
  expect(dock.shown).toBe(1);
  expect(window.visible).toBe(true);
});

test('when the server stops by itself the window says so with its log, and Restart brings DuckDock back on the same port', async () => {
  const window = await opened();
  const port = storedPort();
  expect(lastLoaded(window)).toBe(`http://127.0.0.1:${port}/`);
  const first = serverPid();
  process.kill(first, 'SIGKILL');
  const page = await stoppedPageShown(window);
  expect(page).toContain('<h1>DuckDock&#39;s server stopped</h1>');
  expect(page).toContain('Restart');
  expect(page).toContain('Open log');
  expect(page).toContain(`fake server listening on ${port}`);
  const restart = handlers.get(CHANNELS.serverRestart);
  const openLog = handlers.get(CHANNELS.serverOpenLog);
  if (!restart || !openLog) throw new Error('the stopped page has no restart or log handler');
  expect(() => restart({ sender: {} })).toThrow();
  await openLog({ sender: window.webContents });
  expect(openedPaths).toEqual([join(home, LOGS_FOLDER)]);
  await restart({ sender: window.webContents });
  expect(lastLoaded(window)).toBe(`http://127.0.0.1:${port}/`);
  expect(storedPort()).toBe(port);
  expect(serverPid()).not.toBe(first);
  expect(alive(serverPid())).toBe(true);
  expect(desktopLog()).toContain('server exited: code null, signal SIGKILL');
  expect(desktopLog()).toContain(`server restarted on http://127.0.0.1:${port}`);
});

test('a quit while agents work shows the window and asks first; Keep running keeps DuckDock and its server', async () => {
  const window = await opened();
  window.hide();
  const titles = ['One', 'Two', 'Three', 'Four', 'Five'];
  writeFileSync(workFile, JSON.stringify({ tasks: titles.map((title, n) => ({ id: String(n), title })), lead_turns: 1 }));
  answers.push(KEEP_RUNNING);
  trayQuit();
  expect(quitEvents.at(-1)?.prevented).toBe(true);
  const box = await until(async () => asked[0], STATE_WITHIN_MS, 'the question before quitting');
  expect(box.message).toBe('DuckDock is still working on 5 tasks and answering in 1 chat.');
  expect(box.detail).toBe('• One\n• Two\n• Three\n• Four\n• 1 more\n\nQuitting stops the agents mid-task.');
  expect(box.buttons).toEqual(['Keep running', 'Quit anyway']);
  expect(window.visible).toBe(true);
  await until(async () => (desktopLog().includes('the person kept DuckDock running') ? true : undefined), STATE_WITHIN_MS, 'the quit called off');
  expect(alive(serverPid())).toBe(true);
  expect(desktopLog()).not.toContain('quitting:');
  writeFileSync(workFile, JSON.stringify({ tasks: [], lead_turns: 0 }));
});

test('a quit after the server died is not held, and every way the app ends is in the desktop log', async () => {
  const window = await opened();
  app.emit('window-all-closed');
  process.kill(serverPid(), 'SIGKILL');
  await stoppedPageShown(window);
  const held = quitEvents.length;
  trayQuit();
  expect(quitEvents.length).toBe(held + 1);
  expect(quitEvents.at(-1)?.prevented).toBe(false);
  app.emit('quit', {}, 0);
  const written = desktopLog();
  expect(written).toContain('started: version 0.0.0');
  expect(written).toContain('all windows closed; DuckDock keeps running');
  expect(written).toContain('quitting: Quit in the menu bar or tray menu');
  expect(written).toContain('quit: code 0');
});

test('a link out of the window opens in the browser only when it is a web address', async () => {
  const window = await opened();
  if (!openHandler) throw new Error('the window has no handler for new windows');
  const links = ['https://duckdock.dev/docs', 'http://example.com/', 'file:///etc/passwd', 'smb://host/share', 'javascript:alert(1)', 'x-custom-app://run', 'mailto:someone@example.com'];
  openedOutside.length = 0;
  for (const url of links) expect(openHandler({ url }).action).toBe('deny');
  for (const url of links) {
    let prevented = false;
    window.webContents.emit('will-navigate', { preventDefault: () => { prevented = true; } }, url);
    expect(prevented).toBe(true);
  }
  expect(openedOutside).toEqual(['https://duckdock.dev/docs', 'http://example.com/', 'https://duckdock.dev/docs', 'http://example.com/']);
});

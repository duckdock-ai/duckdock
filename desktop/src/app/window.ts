import { BrowserWindow, app, nativeTheme, shell, type BrowserWindowConstructorOptions } from 'electron';
import { join } from 'node:path';
import { CHANNELS, TITLE_STRIP_HEIGHT, desktopPlatform, titleBarOf, type TitleBar, type TitleBarColors } from './bridge.js';

const WINDOW_WIDTH = 1440;
const WINDOW_HEIGHT = 900;
const MIN_WIDTH = 960;
const MIN_HEIGHT = 600;
const MAC_LIGHT_SIZE = 14;
const MAC_TRAFFIC_LIGHTS = { x: (TITLE_STRIP_HEIGHT - MAC_LIGHT_SIZE) / 2, y: (TITLE_STRIP_HEIGHT - MAC_LIGHT_SIZE) / 2 };
const LIGHT_BAR: TitleBarColors = { color: '#f1f1f1', symbolColor: '#000000' };
const DARK_BAR: TitleBarColors = { color: '#141414', symbolColor: '#fafafa' };

function titleBarOptions(): BrowserWindowConstructorOptions {
  if (process.platform === 'darwin') return { titleBarStyle: 'hidden', trafficLightPosition: MAC_TRAFFIC_LIGHTS };
  return { titleBarStyle: 'hidden', titleBarOverlay: { ...(nativeTheme.shouldUseDarkColors ? DARK_BAR : LIGHT_BAR), height: TITLE_STRIP_HEIGHT } };
}

export function paintTitleBar(window: BrowserWindow, colors: TitleBarColors) {
  if (process.platform !== 'darwin') window.setTitleBarOverlay({ ...colors, height: TITLE_STRIP_HEIGHT });
}

export const titleBarNow = (window: BrowserWindow): TitleBar => titleBarOf(desktopPlatform(process.platform), window.isFullScreen());

function tellTitleBar(window: BrowserWindow) {
  window.webContents.send(CHANNELS.titleBarChanged, titleBarNow(window));
}

export interface WindowHost { url: string; keepRunning: () => boolean }

const sameOrigin = (target: string, origin: string) => {
  try { return new URL(target).origin === origin; } catch { return false; }
};

export function openWindow(host: WindowHost, path = '/'): BrowserWindow {
  const origin = new URL(host.url).origin;
  const window = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    title: 'DuckDock',
    show: false,
    ...titleBarOptions(),
    webPreferences: { preload: join(app.getAppPath(), 'dist', 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (!sameOrigin(url, origin)) void shell.openExternal(url);
    return { action: sameOrigin(url, origin) ? 'allow' : 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (sameOrigin(url, origin)) return;
    event.preventDefault();
    void shell.openExternal(url);
  });
  window.on('close', (event) => {
    if (!host.keepRunning()) return;
    event.preventDefault();
    window.hide();
  });
  window.on('enter-full-screen', () => tellTitleBar(window));
  window.on('leave-full-screen', () => tellTitleBar(window));
  window.once('ready-to-show', () => window.show());
  void window.loadURL(new URL(path, origin).toString());
  return window;
}

export function showPath(window: BrowserWindow, host: WindowHost, path: string) {
  const origin = new URL(host.url).origin;
  if (path !== '/') void window.loadURL(new URL(path, origin).toString());
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

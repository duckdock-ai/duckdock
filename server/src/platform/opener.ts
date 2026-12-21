import { spawn } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const OPENER_FILE = 'open.html';
const OWNER_ONLY = 0o600;
const OPENERS: Partial<Record<NodeJS.Platform, string[]>> = { darwin: ['open'], linux: ['xdg-open'], win32: ['rundll32.exe', 'url.dll,FileProtocolHandler'] };

const attribute = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const redirect = (url: string) => `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${attribute(url)}"><title>DuckDock</title></head>
<body><a href="${attribute(url)}">DuckDock</a></body></html>
`;

export function openerPage(url: string, folder: string): string {
  const page = join(folder, OPENER_FILE);
  writeFileSync(page, redirect(url), { mode: OWNER_ONLY });
  chmodSync(page, OWNER_ONLY);
  return page;
}

const TEST_RUN = 'test';
const NO_DIALOGS = 'DUCKDOCK_NO_DIALOGS';
const HEADLESS_MARKS = ['CI', 'SSH_CONNECTION', 'SSH_TTY'];
export const desktopBarred = (): boolean => process.env.NODE_ENV === TEST_RUN || Boolean(process.env[NO_DIALOGS]) || HEADLESS_MARKS.some((mark) => Boolean(process.env[mark]));
const hasDesktop = () => !desktopBarred() && (process.platform !== 'linux' || Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY));

const heldBack: string[] = [];
export const heldBackFromDesktop = (): string[] => [...heldBack];
export const holdBack = (what: string): void => { heldBack.push(what); };

export const canOpenOnDesktop = (): boolean => Boolean(OPENERS[process.platform]) && hasDesktop();

export function openOnDesktop(path: string): boolean {
  const [opener, ...words] = OPENERS[process.platform] ?? [];
  if (desktopBarred()) { holdBack(path); return false; }
  if (!opener || !hasDesktop()) return false;
  const child = spawn(opener, [...words, pathToFileURL(path).href], { stdio: 'ignore', detached: true, windowsHide: true });
  child.once('error', () => undefined);
  child.unref();
  return true;
}

export const openInBrowser = (page: string): boolean => openOnDesktop(page);

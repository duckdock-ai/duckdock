import { spawn } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Command } from 'commander';
import { home, interfaceUrl } from '../lib/env.js';
import { api } from '../lib/http.js';
import { printJson, wantsJson } from '../lib/output.js';

const OPENERS: Partial<Record<NodeJS.Platform, string>> = { darwin: 'open', linux: 'xdg-open' };

const OPENER_FILE = 'open.html';
const OWNER_ONLY = 0o600;
const attribute = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const redirect = (url: string) => `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${attribute(url)}"><title>DuckDock</title></head>
<body><a href="${attribute(url)}">DuckDock</a></body></html>
`;
export function openerPage(url: string, folder = home()): string {
  const page = join(folder, OPENER_FILE);
  writeFileSync(page, redirect(url), { mode: OWNER_ONLY });
  chmodSync(page, OWNER_ONLY);
  return page;
}

export const SINGLE_USE_NOTE = 'This link signs you in once.';
export async function openInterface(open: boolean): Promise<{ url: string; singleUse: boolean; opened: boolean }> {
  const { path } = await api<{ path: string }>('/people/owner-link', 'POST', {});
  const url = `${interfaceUrl()}${path}`;
  const opener = OPENERS[process.platform];
  const opened = open && opener !== undefined;
  if (opened && opener) spawn(opener, [pathToFileURL(openerPage(url)).href], { stdio: 'ignore', detached: true }).unref();
  return { url, singleUse: true, opened };
}

export function registerDashboard(program: Command) {
  program.command('dashboard').description('Open the interface in a browser, signed in as the owner of this machine')
    .option('--no-open', 'Only print the address').option('--json', 'Print JSON')
    .action(async (opts: { open: boolean; json?: boolean }) => {
      const { url, singleUse } = await openInterface(opts.open && !wantsJson(opts));
      if (wantsJson(opts)) printJson({ url, single_use: singleUse });
      else console.log(`${url}${singleUse ? `\n${SINGLE_USE_NOTE}` : ''}`);
    });
}

import { spawn } from 'node:child_process';
import type { Command } from 'commander';
import { interfaceUrl } from '../lib/env.js';
import { api } from '../lib/http.js';
import { printJson, wantsJson } from '../lib/output.js';

const OPENERS: Partial<Record<NodeJS.Platform, string>> = { darwin: 'open', linux: 'xdg-open' };

export const SINGLE_USE_NOTE = 'This link signs you in once; it is valid for seven days.';
export async function openInterface(open: boolean): Promise<{ url: string; singleUse: boolean; opened: boolean }> {
  const { token } = await api<{ token: string | null }>('/people/owner-link', 'POST', {});
  const url = token ? `${interfaceUrl()}/join/${token}` : interfaceUrl();
  const opener = OPENERS[process.platform];
  const opened = open && opener !== undefined;
  if (opened && opener) spawn(opener, [url], { stdio: 'ignore', detached: true }).unref();
  return { url, singleUse: token !== null, opened };
}

export function registerDashboard(program: Command) {
  program.command('dashboard').description('Open the interface in a browser, signed in as the operator of this machine')
    .option('--no-open', 'Only print the address').option('--json', 'Print JSON')
    .action(async (opts: { open: boolean; json?: boolean }) => {
      const { url, singleUse } = await openInterface(opts.open && !wantsJson(opts));
      if (wantsJson(opts)) printJson({ url, single_use: singleUse });
      else console.log(`${url}${singleUse ? `\n${SINGLE_USE_NOTE}` : ''}`);
    });
}

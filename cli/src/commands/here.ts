import type { Command } from 'commander';
import { chatBanner } from '../lib/banner.js';
import { isLoopback, place, serverUrl } from '../lib/env.js';
import { Expected } from '../lib/output.js';
import { release } from '../lib/version.js';
import { language } from '../chat/client.js';
import { inTerminal } from '../chat/terminal.js';
import { useLanguage, w } from '../chat/words.js';
import { here, type Opening } from '../here/client.js';
import { HereSession } from '../here/session.js';
import { modeLabel } from '../here/view.js';
import type { HereNow } from '../../../server/src/here/here.shared.js';
import { chatHere } from './chat.js';

interface HereOptions { continue?: boolean; runtime?: string; model?: string }

function banner(now: HereNow): string[] {
  const { session: s } = now;
  const remote = !isLoopback(new URL(serverUrl()).hostname) || !isLoopback(place().host);
  return chatBanner({
    version: `v${release()}`,
    project: s.project,
    place: remote ? `${s.folder} · ${serverUrl()}` : s.folder,
    model: w().modelLine(s.model || s.runtime, [s.runtime, s.connection].filter(Boolean).join(' · ')),
    waiting: modeLabel(s),
    hint: w().here.bannerHint,
  }, process.stdout.columns || 0);
}

async function work(opening: Opening) {
  useLanguage(await language());
  if (!chatHere()) throw new Expected(w().here.noTerminal);
  const now = await here.open(opening);
  console.log(`${banner(now).join('\n')}\n`);
  inTerminal((leave) => new HereSession(now, process.stdout, leave)).open();
}

export function registerHere(program: Command) {
  program.command('here').description('Work with one agent directly in this folder, turn by turn, with approvals and diffs')
    .option('-c, --continue', 'Continue the last session in this folder')
    .option('--runtime <id>', 'claude-code, codex or duckdock (default: the agent\'s own)')
    .option('--model <id>', 'The model for the session (default: the agent\'s or the connection\'s)')
    .action(async (opts: HereOptions) => {
      await work({ folder: process.cwd(), continue: opts.continue === true, ...(opts.runtime ? { runtime: opts.runtime } : {}), ...(opts.model ? { model: opts.model } : {}) });
    });
}

import { HERE_MODES } from '../../../server/src/db/schema/here.js';
import { theme } from '../lib/output.js';
import { serverUrl } from '../lib/env.js';
import { copyText, helpLines } from '../chat/desk.js';
import { shortCount } from '../chat/status.js';
import { w } from '../chat/words.js';
import { here } from './client.js';
import type { HereSession } from './session.js';

export const HERE_SLASH = ['help', 'model', 'runtime', 'mode', 'task', 'check', 'review', 'undo', 'new', 'copy', 'status', 'quit'] as const;
export type HereSlash = (typeof HERE_SLASH)[number];
export const HERE_ALIASES: Partial<Record<string, HereSlash>> = { exit: 'quit', q: 'quit', clear: 'new', '?': 'help' };
const RUNTIMES = ['claude-code', 'codex', 'duckdock'];
const INDENT = '  ';

const isMode = (word: string): word is (typeof HERE_MODES)[number] => HERE_MODES.some((mode) => mode === word);
const modeName = (mode: string) => (isMode(mode) ? w().here.modes[mode] : mode);

async function changed(session: HereSession, change: { mode?: string; runtime?: string; model?: string }, said: string): Promise<string[]> {
  session.now = { ...(await here.set(session.id, change)), lines: [] };
  return [theme.success(`${INDENT}✓ ${said}`)];
}

function runtimes(session: HereSession): string[] {
  const current = session.now.session.runtime;
  return ['', theme.heading(w().here.runtimesTitle), ...RUNTIMES.map((id) => `${INDENT}${id === current ? theme.success('●') : ' '} ${theme.command(id)}`), theme.muted(w().here.runtimeHint)];
}

function status(session: HereSession): string[] {
  const { session: s } = session.now;
  const facts = w().here.facts;
  const rows: [string, string][] = [[facts.server, serverUrl()], [facts.project, s.project], [facts.folder, s.folder], [facts.agent, s.agent], [facts.runtime, `${s.runtime}${s.connection ? ` · ${s.connection}` : ''}`], [facts.model, s.model || '—'], [facts.mode, modeName(s.mode)], [facts.tokens, shortCount(s.tokens)]];
  const width = Math.max(...rows.map(([k]) => k.length));
  return ['', ...rows.map(([k, v]) => `${INDENT}${theme.muted(k.padEnd(width))}  ${v}`)];
}

export async function hereSlash(session: HereSession, name: HereSlash, args: string): Promise<void> {
  const words = w().here;
  const word = args.trim();
  const run: Record<HereSlash, () => Promise<string[]> | string[]> = {
    help: () => helpLines(HERE_SLASH, words),
    model: () => (word ? changed(session, { model: word }, words.modelSet(word)) : [theme.muted(`${INDENT}${words.modelNow(session.now.session.model)}`), theme.muted(words.modelHint)]),
    runtime: () => (word ? changed(session, { runtime: word }, words.runtimeSet(word)) : runtimes(session)),
    mode: () => {
      const order = HERE_MODES;
      const next = isMode(word) ? word : order[(order.indexOf(isMode(session.now.session.mode) ? session.now.session.mode : 'ask') + 1) % order.length] ?? 'ask';
      return changed(session, { mode: next }, words.modeSet(modeName(next)));
    },
    task: async () => { await here.task(session.id, word); return []; },
    check: async () => { session.talk.print([theme.muted(`${INDENT}${words.checking}`)]); await here.check(session.id); return []; },
    review: async () => { await here.review(session.id); return []; },
    undo: async () => session.offerUndo(await here.turnChanges(session.id)),
    new: async () => { session.restart(await here.open({ folder: session.root, continue: false })); return []; },
    copy: () => copyText(session.talk.lastAnswer),
    status: () => status(session),
    quit: () => { session.quit(); return []; },
  };
  session.talk.print(await run[name]());
}

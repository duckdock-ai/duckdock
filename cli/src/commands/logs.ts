import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Command } from 'commander';
import { home } from '../lib/env.js';
import { answers, api } from '../lib/http.js';
import { theme } from '../lib/output.js';

const DEFAULT_LIMIT = 200;
const DEFAULT_INTERVAL_MS = 1000;
interface Tail { file: string; cursor: number; lines: string[] }
interface Options { limit: string; follow?: boolean; interval: string; json?: boolean; plain?: boolean }

const LEVELS: Record<string, (text: string) => string> = { error: theme.error, warn: theme.warn };
function print(line: string, opts: Options) {
  const [time = '', level = '', ...rest] = line.split(' ');
  if (opts.json) { console.log(JSON.stringify({ type: 'log', time, level, message: rest.join(' ') })); return; }
  console.log(opts.plain ? line : `${theme.muted(time)} ${(LEVELS[level] ?? theme.muted)(level)} ${rest.join(' ')}`);
}
const note = (opts: Options, message: string) => (opts.json ? console.log(JSON.stringify({ type: 'notice', message })) : console.error(theme.muted(message)));

function fromFile(limit: number): Tail {
  const dir = join(home(), 'logs');
  const file = existsSync(dir) ? readdirSync(dir).filter((f) => /^duckdock-\d{4}-\d{2}-\d{2}\.log$/.test(f)).sort().at(-1) : undefined;
  if (!file) return { file: dir, cursor: 0, lines: [] };
  return { file: join(dir, file), cursor: 0, lines: readFileSync(join(dir, file), 'utf8').split('\n').filter(Boolean).slice(-limit) };
}

async function logs(opts: Options) {
  const limit = Number(opts.limit) || DEFAULT_LIMIT;
  const live = await answers();
  const first = live ? await api<Tail>(`/logs?limit=${limit}`) : fromFile(limit);
  if (!live) note(opts, `DuckDock does not run: this is the end of ${first.file}`);
  if (opts.json) console.log(JSON.stringify({ type: 'meta', file: first.file, live }));
  for (const line of first.lines) print(line, opts);
  if (!opts.follow || !live) return;
  let cursor = first.cursor;
  for (;;) {
    await new Promise((r) => setTimeout(r, Number(opts.interval) || DEFAULT_INTERVAL_MS));
    const next = await api<Tail>(`/logs?cursor=${cursor}`).catch(() => null);
    if (!next) { note(opts, 'Lost the connection to DuckDock; waiting for it to come back.'); continue; }
    for (const line of next.lines) print(line, opts);
    cursor = next.cursor;
  }
}

export function registerLogs(program: Command) {
  program.command('logs').description("DuckDock's log, through the running server")
    .option('--limit <lines>', 'How many lines from the end', String(DEFAULT_LIMIT)).option('--follow', 'Keep printing new lines')
    .option('--interval <ms>', 'How often to ask when following', String(DEFAULT_INTERVAL_MS)).option('--json', 'One JSON record per line').option('--plain', 'Lines as written, without colour')
    .action(logs);
}

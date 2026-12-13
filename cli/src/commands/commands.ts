import type { Command } from 'commander';
import { z } from 'zod';
import { say } from '../lib/env.js';
import { api } from '../lib/http.js';
import { Expected, hint, printJson, table, wantsJson } from '../lib/output.js';

interface Listed { name: string; effect: string; description: string }
const DEFAULT_COLUMNS = 120;
const GAPS = 4;
const Whole = z.record(z.string(), z.unknown());

const firstSentence = (text: string) => text.split(/(?<=\.)\s/)[0] ?? text;
const cut = (text: string, room: number) => (text.length > room ? `${text.slice(0, Math.max(room - 1, 0))}…` : text);
const read = (raw: string): unknown => { try { return JSON.parse(raw); } catch { return raw; } };

function field(word: string): [string, unknown] {
  const at = word.indexOf('=');
  if (at <= 0) throw new Expected(`"${word}" is not a field: write name=value.`, [say('run <command> --shape')]);
  return [word.slice(0, at), read(word.slice(at + 1))];
}

function whole(json: string): Record<string, unknown> {
  const value = Whole.safeParse(read(json));
  if (!value.success) throw new Expected('--input takes a JSON object.');
  return value.data;
}

const path = (name: string) => `/commands/${encodeURIComponent(name)}`;

export function registerCommands(program: Command) {
  program.command('commands').description('Everything the running DuckDock can do, as named commands: the same ones the interface and the lead agent use')
    .argument('[about]', 'A word to narrow the list by').option('--json', 'Print JSON')
    .action(async (about: string | undefined, opts: { json?: boolean }) => {
      const word = about?.toLowerCase();
      const list = (await api<Listed[]>('/commands')).filter((c) => !word || c.name.toLowerCase().includes(word) || c.description.toLowerCase().includes(word)).sort((a, b) => a.name.localeCompare(b.name));
      if (wantsJson(opts)) { printJson(list); return; }
      if (!list.length) { console.log(`No command is about "${about ?? ''}".`); return; }
      const room = (process.stdout.columns ?? DEFAULT_COLUMNS) - Math.max(...list.map((c) => c.name.length)) - Math.max(...list.map((c) => c.effect.length)) - GAPS;
      console.log(table(['Command', 'Effect', 'What it does'], list.map((c) => [c.name, c.effect, cut(firstSentence(c.description), room)])));
      hint('Next', say('run <command> --shape'));
    });

  program.command('run').description('Run one command of the running DuckDock by name, as the operator of this machine')
    .argument('<command>', `A name from \`${say('commands')}\``).argument('[fields...]', 'The input, as name=value; a value is read as JSON when it is JSON')
    .option('--input <json>', 'The whole input as one JSON object').option('--shape', 'Show the input the command takes and do not run it').option('--json', 'Print JSON')
    .action(async (name: string, fields: string[], opts: { input?: string; shape?: boolean; json?: boolean }) => {
      if (opts.shape) { printJson((await api<{ output: unknown }>(path(name))).output); return; }
      const input = { ...(opts.input ? whole(opts.input) : {}), ...Object.fromEntries(fields.map(field)) };
      const { output } = await api<{ output: unknown }>(path(name), 'POST', input);
      if (wantsJson(opts) || typeof output !== 'string') printJson(output); else console.log(output);
    });
}

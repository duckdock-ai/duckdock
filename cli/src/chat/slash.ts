import { SLASH_LIST } from '../../../server/src/chat/slashList.shared.js';

export const SLASH = ['help', 'tasks', 'task', 'board', 'approve', 'return', 'new', 'mode', 'do', 'model', 'settings', 'status', 'copy', 'quit'] as const;
export type SlashName = (typeof SLASH)[number];
export const TERMINAL_ONLY: SlashName[] = SLASH.filter((name) => !SLASH_LIST.some((one) => one.name === name));
export const SLASH_NAMES: string[] = [...SLASH_LIST.map((one) => one.name), ...TERMINAL_ONLY];
const ALIASES: Record<string, SlashName> = { exit: 'quit', q: 'quit', clear: 'new', '?': 'help' };
const TAKES_TASK: SlashName[] = ['task', 'approve', 'return'];
const TAKES_MODEL: SlashName[] = ['model'];

export type Parsed<N extends string = SlashName> = { kind: 'slash'; name: N; args: string } | { kind: 'other'; name: string; args: string } | { kind: 'text' };

export function parseNamed<N extends string>(input: string, names: readonly N[], aliases: Partial<Record<string, N>>): Parsed<N> {
  const text = input.trim();
  if (!text.startsWith('/') || text.startsWith('//')) return { kind: 'text' };
  const space = text.search(/\s/);
  const word = (space < 0 ? text.slice(1) : text.slice(1, space)).toLowerCase();
  const args = space < 0 ? '' : text.slice(space).trim();
  const name = names.find((s) => s === word) ?? aliases[word];
  return name ? { kind: 'slash', name, args } : { kind: 'other', name: word, args };
}
export const parseSlash = (input: string): Parsed => parseNamed(input, SLASH, ALIASES);

export interface TaskArgs { id: string | null; rest: string }
export function taskArgs(args: string, ids: string[]): TaskArgs {
  const [first = '', ...rest] = args.split(/\s+/).filter(Boolean);
  const found = ids.filter((id) => id === first || (first.length > 0 && id.startsWith(first)));
  const [only] = found;
  if (found.length === 1 && only) return { id: only, rest: rest.join(' ') };
  return { id: null, rest: args.trim() };
}

export interface Known { tasks: string[]; models: string[] }
export function candidates(line: string, known: Known): string[] {
  if (!line.startsWith('/')) return [];
  const space = line.indexOf(' ');
  if (space < 0) {
    const word = line.slice(1).toLowerCase();
    return SLASH_NAMES.filter((s) => s.startsWith(word)).map((s) => `/${s}`);
  }
  const parsed = parseSlash(line);
  if (parsed.kind !== 'slash' || line.slice(space + 1).includes(' ')) return [];
  const word = line.slice(space + 1);
  const pool = TAKES_TASK.includes(parsed.name) ? known.tasks : TAKES_MODEL.includes(parsed.name) ? known.models : [];
  return pool.filter((value) => value.startsWith(word));
}

const sharedStart = (words: string[]): string => {
  const [first = '', ...rest] = words;
  let end = first.length;
  for (const word of rest) while (end > 0 && !word.startsWith(first.slice(0, end))) end -= 1;
  return first.slice(0, end);
};

export interface Completed { line: string; options: string[] }
export const complete = (line: string, known: Known): Completed => completedFrom(line, candidates(line, known));
export const completeName = (line: string, names: readonly string[]): Completed => completedFrom(line, line.includes(' ') ? [] : names.filter((s) => s.startsWith(line.slice(1).toLowerCase())).map((s) => `/${s}`));
function completedFrom(line: string, options: string[]): Completed {
  if (!options.length) return { line, options };
  const space = line.indexOf(' ');
  const before = space < 0 ? '' : line.slice(0, space + 1);
  const [only] = options;
  if (options.length === 1 && only) return { line: `${before}${only} `, options: [] };
  const common = sharedStart(options);
  return { line: `${before}${common.length > line.length - before.length ? common : line.slice(before.length)}`, options };
}

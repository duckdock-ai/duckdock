import { existsSync, lstatSync, readdirSync, statSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { Glob } from 'bun';
import { z } from 'zod';
import { git } from '../../../platform/gitRun.js';
import { binary, declared, FILE_BYTES, FOUND_LIMIT, LINE_CHARS } from './fileTools.js';
import type { LoopTool, ToolAnswer } from './loop.js';
import { ripgrep, ripgrepLines, RipgrepFailed, type Ripgrep } from './ripgrep.js';
import { reach, shown, type Scope } from './scope.js';

export const CONTEXT_LINES = 50;
const SKIPPED = new Set(['.git', 'node_modules']);
const NOT_GIT = '!.git';
const GROUP_BREAK = '--';
const LINE_OF_MATCH = /^\d+:/;
export const SCAN_SLICE_MS = 8;
export const SCAN_CHUNK_LINES = 512;

type Pause = () => Promise<void>;
const nextTurn = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve); });
export function slicer(sliceMs = SCAN_SLICE_MS): Pause {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < sliceMs) return;
    await nextTurn();
    since = performance.now();
  };
}

export type FindRipgrep = () => Promise<Ripgrep | null>;
const failed = (text: string): ToolAnswer => ({ text, isError: true });
const clipped = (line: string) => (line.length > LINE_CHARS ? `${line.slice(0, LINE_CHARS)}…` : line);

async function paged(lines: AsyncIterable<string>, offset: number, limit: number): Promise<{ shown: string[]; more: boolean }> {
  const out: string[] = [];
  let seen = 0;
  for await (const line of lines) {
    seen += 1;
    if (seen <= offset) continue;
    if (out.length === limit) return { shown: out, more: true };
    out.push(line);
  }
  return { shown: out, more: false };
}

function told(page: { shown: string[]; more: boolean }, offset: number, none: string): string {
  if (!page.shown.length) return offset ? `${none} (nothing after offset ${offset})` : none;
  const next = offset + page.shown.length;
  return page.more ? `${page.shown.join('\n')}\n(More results not shown; go on with offset ${next}, or narrow the search.)` : page.shown.join('\n');
}

async function listedFiles(scope: Scope, base: string): Promise<string[]> {
  if (statSync(base).isFile()) return [base];
  if (base === scope.cwd || base.startsWith(`${scope.cwd}/`)) {
    const listed = await git(base, 'ls-files', '-z', '--cached', '--others', '--exclude-standard');
    return listed.split('\0').filter(Boolean).map((name) => join(base, name)).filter((path) => lstatSync(path, { throwIfNoEntry: false })?.isFile() === true).sort();
  }
  return readdirSync(base, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !e.parentPath.split('/').some((part) => SKIPPED.has(part))).map((e) => join(e.parentPath, e.name)).sort();
}

const globInput = z.object({
  pattern: z.string().describe('A glob such as "src/**/*.ts", matched against paths relative to the folder'),
  path: z.string().optional().describe('The folder to search in; the working copy when left out'),
});

async function* globbedByRipgrep(rg: Ripgrep, base: string, pattern: string, signal: AbortSignal): AsyncGenerator<string> {
  for await (const line of ripgrepLines(rg, { cwd: base, args: ['--files', '--hidden', '--sortr=modified', `--glob=${pattern}`, `--glob=${NOT_GIT}`], signal })) yield join(base, line);
}

async function* globbedByScan(scope: Scope, base: string, pattern: string): AsyncGenerator<string> {
  const glob = new Glob(pattern);
  const matched = (await listedFiles(scope, base)).filter((path) => glob.match(relative(base, path)));
  const dated = await Promise.all(matched.map(async (path) => ({ path, at: (await stat(path)).mtimeMs })));
  for (const { path } of dated.sort((a, b) => b.at - a.at)) yield path;
}

function globTool(scope: Scope, find: FindRipgrep): LoopTool {
  return {
    name: 'Glob', parallel: true, input: globInput, inputSchema: declared(globInput),
    description: `Find files by a glob pattern, newest first, at most ${FOUND_LIMIT}. Files git ignores are left out.`,
    run: async (raw, signal) => {
      const input = globInput.parse(raw);
      const base = reachable(scope, input.path);
      if (!base) return failed(`${input.path ?? '.'} does not exist.`);
      const rg = await find();
      const paths = rg && statSync(base).isDirectory() ? globbedByRipgrep(rg, base, input.pattern, signal) : globbedByScan(scope, base, input.pattern);
      const page = await paged(shownAll(scope, paths), 0, FOUND_LIMIT);
      return { text: told(page, 0, 'No files match.') };
    },
  };
}

async function* shownAll(scope: Scope, paths: AsyncIterable<string>): AsyncGenerator<string> {
  for await (const path of paths) yield shown(scope, path);
}

function reachable(scope: Scope, asked: string | undefined): string | null {
  const path = reach(scope, asked ?? '.', false);
  return existsSync(path) ? path : null;
}

const MODES = ['files_with_matches', 'content', 'count'] as const;
const grepInput = z.object({
  pattern: z.string().describe('A regular expression in ripgrep syntax; escape literal braces, as in interface\\{\\}'),
  path: z.string().optional().describe('A file or folder to search; the working copy when left out'),
  glob: z.string().optional().describe('Only files whose path matches this glob, such as "*.ts" or "src/**/*.tsx"'),
  output_mode: z.enum(MODES).optional().describe('files_with_matches (default): the files; content: the matching lines with numbers; count: matching lines per file'),
  case_insensitive: z.boolean().optional(),
  '-A': z.number().int().min(0).max(CONTEXT_LINES).optional().describe('Content mode: lines to show after each match'),
  '-B': z.number().int().min(0).max(CONTEXT_LINES).optional().describe('Content mode: lines to show before each match'),
  '-C': z.number().int().min(0).max(CONTEXT_LINES).optional().describe('Content mode: lines to show before and after each match'),
  multiline: z.boolean().optional().describe('Let the pattern span lines, with . matching line ends too'),
  head_limit: z.number().int().min(1).optional().describe(`How many results to show, ${FOUND_LIMIT} when left out`),
  offset: z.number().int().min(0).optional().describe('How many results to skip, to read on past an earlier page'),
});
type GrepInput = z.infer<typeof grepInput>;
interface Around { before: number; after: number }
const aroundOf = (input: GrepInput): Around => ({ before: input['-B'] ?? input['-C'] ?? 0, after: input['-A'] ?? input['-C'] ?? 0 });

function ripgrepArgs(input: GrepInput): string[] {
  const around = aroundOf(input);
  const mode = input.output_mode ?? 'files_with_matches';
  const shape = { files_with_matches: ['--files-with-matches'], count: ['--count', '--null', '--with-filename'], content: ['--line-number', '--null', '--with-filename', '--no-heading', `--before-context=${around.before}`, `--after-context=${around.after}`] }[mode];
  return [
    ...shape, '--hidden', '--sort=path', `--max-columns=${LINE_CHARS}`, '--max-columns-preview', `--max-filesize=${FILE_BYTES}`,
    ...(input.case_insensitive ? ['--ignore-case'] : []), ...(input.multiline ? ['--multiline', '--multiline-dotall'] : []),
    ...(input.glob ? [`--glob=${input.glob}`] : []), `--glob=${NOT_GIT}`, '--regexp', input.pattern,
  ];
}

function ripgrepLine(scope: Scope, cwd: string, line: string): string {
  const cut = line.indexOf('\0');
  if (cut === -1) return line === GROUP_BREAK ? line : shown(scope, join(cwd, line));
  const path = shown(scope, join(cwd, line.slice(0, cut)));
  const rest = line.slice(cut + 1);
  return /^\d+$/.test(rest) || LINE_OF_MATCH.test(rest) ? `${path}:${rest}` : `${path}-${rest}`;
}

async function* grepByRipgrep(rg: Ripgrep, place: { scope: Scope; base: string; signal: AbortSignal }, input: GrepInput): AsyncGenerator<string> {
  const file = statSync(place.base).isFile();
  const cwd = file ? dirname(place.base) : place.base;
  for await (const line of ripgrepLines(rg, { cwd, args: [...ripgrepArgs(input), file ? basename(place.base) : '.'], signal: place.signal })) yield ripgrepLine(place.scope, cwd, line);
}

async function linesMatching(lines: string[], regex: RegExp, pause: Pause): Promise<number[]> {
  const hits: number[] = [];
  for (let from = 0; from < lines.length; from += SCAN_CHUNK_LINES) {
    const to = Math.min(lines.length, from + SCAN_CHUNK_LINES);
    for (let i = from; i < to; i += 1) if (regex.test(lines[i] ?? '')) hits.push(i);
    await pause();
  }
  return hits;
}

function matchedAcross(text: string, lines: string[], regex: RegExp): number[] {
  const starts: number[] = [];
  lines.reduce((at, line) => { starts.push(at); return at + line.length + 1; }, 0);
  const lineAt = (offset: number) => { let i = 0; while (i + 1 < starts.length && (starts[i + 1] ?? 0) <= offset) i += 1; return i; };
  const hit = new Set<number>();
  for (const match of text.matchAll(regex)) {
    const from = lineAt(match.index);
    const to = lineAt(match.index + Math.max(match[0].length - 1, 0));
    for (let i = from; i <= to; i += 1) hit.add(i);
  }
  return [...hit].sort((a, b) => a - b);
}

function contentLines(path: string, lines: string[], hits: number[], around: Around): string[] {
  const hit = new Set(hits);
  const shownAt = new Set(hits.flatMap((i) => Array.from({ length: around.before + around.after + 1 }, (_, k) => i - around.before + k)).filter((i) => i >= 0 && i < lines.length));
  const order = [...shownAt].sort((a, b) => a - b);
  return order.flatMap((i, k) => {
    const gap = (around.before || around.after) && k > 0 && i !== (order[k - 1] ?? i) + 1 ? [GROUP_BREAK] : [];
    return [...gap, `${path}${hit.has(i) ? ':' : '-'}${i + 1}${hit.has(i) ? ':' : '-'}${clipped(lines[i] ?? '')}`];
  });
}

interface Scan { scope: Scope; base: string; regex: RegExp; glob: Glob | null; byName: boolean; pause: Pause }
async function* grepByScan(scan: Scan, input: GrepInput): AsyncGenerator<string> {
  const mode = input.output_mode ?? 'files_with_matches';
  let groups = 0;
  for (const path of await listedFiles(scan.scope, scan.base)) {
    if (scan.glob && !scan.glob.match(scan.byName ? basename(path) : relative(scan.base, path))) continue;
    const bytes = await readFile(path);
    if (bytes.length > FILE_BYTES || binary(bytes)) continue;
    const text = bytes.toString('utf8');
    const lines = text.split('\n');
    const hits = input.multiline === true ? matchedAcross(text, lines, scan.regex) : await linesMatching(lines, scan.regex, scan.pause);
    await scan.pause();
    if (!hits.length) continue;
    const name = shown(scan.scope, path);
    if (mode === 'files_with_matches') yield name;
    else if (mode === 'count') yield `${name}:${hits.length}`;
    else {
      if (groups > 0 && (aroundOf(input).before || aroundOf(input).after)) yield GROUP_BREAK;
      groups += 1;
      yield* contentLines(name, lines, hits, aroundOf(input));
    }
  }
}

function scanOf(scope: Scope, base: string, input: GrepInput): Scan | string {
  const flags = `m${input.case_insensitive ? 'i' : ''}${input.multiline ? 'gs' : ''}`;
  try {
    return { scope, base, regex: new RegExp(input.pattern, flags), glob: input.glob ? new Glob(input.glob) : null, byName: !input.glob?.includes('/'), pause: slicer() };
  } catch (e) {
    return `The pattern is not a valid regular expression: ${e instanceof Error ? e.message : String(e)}`;
  }
}

async function searched(scope: Scope, find: FindRipgrep, input: GrepInput, signal: AbortSignal): Promise<ToolAnswer> {
  const base = reachable(scope, input.path);
  if (!base) return failed(`${input.path ?? '.'} does not exist.`);
  const rg = await find();
  const scan = rg ?? scanOf(scope, base, input);
  if (typeof scan === 'string') return failed(scan);
  const lines = 'file' in scan ? grepByRipgrep(scan, { scope, base, signal }, input) : grepByScan(scan, input);
  const offset = input.offset ?? 0;
  try {
    return { text: told(await paged(lines, offset, input.head_limit ?? FOUND_LIMIT), offset, 'No matches.') };
  } catch (e) {
    if (e instanceof RipgrepFailed) return failed(`The search failed: ${e.message}`);
    throw e;
  }
}

function grepTool(scope: Scope, find: FindRipgrep): LoopTool {
  return {
    name: 'Grep', parallel: true, input: grepInput, inputSchema: declared(grepInput),
    description: `Search file contents with a regular expression (ripgrep). Files git ignores are left out. Shows ${FOUND_LIMIT} results unless head_limit says otherwise; offset reads on. In content mode -A, -B and -C add lines around each match; multiline lets a pattern span lines.`,
    run: (raw, signal) => searched(scope, find, grepInput.parse(raw), signal),
  };
}

export const searchTools = (scope: Scope, find: FindRipgrep = ripgrep): LoopTool[] => [globTool(scope, find), grepTool(scope, find)];

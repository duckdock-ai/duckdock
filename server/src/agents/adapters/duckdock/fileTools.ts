import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative } from 'node:path';
import { Glob } from 'bun';
import { z } from 'zod';
import { git } from '../../../platform/gitRun.js';
import { applyEdit } from './editMatch.js';
import type { LoopTool, ToolAnswer } from './loop.js';
import { changedAt, reach, readFirst, shown, type Scope } from './scope.js';
import type { JsonObjectSchema } from './transcript.js';

export const READ_LINES = 2000;
export const LINE_CHARS = 2000;
export const PAGE_BYTES = 51_200;
export const LIST_ENTRIES = 500;
export const FOUND_LIMIT = 100;
export const FILE_BYTES = 10_485_760;
export const IMAGE_BYTES = 5_242_880;
export const EDIT_EXCERPT_LINES = 20;
const SNIFF_BYTES = 8000;
const SKIPPED = new Set(['.git', 'node_modules']);
const IMAGES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };

export function declared(input: z.ZodObject): JsonObjectSchema {
  const schema = z.toJSONSchema(input, { io: 'input' });
  return { type: 'object', properties: schema.properties ?? {}, ...(schema.required?.length ? { required: schema.required } : {}) };
}

const failed = (text: string): ToolAnswer => ({ text, isError: true });
const numbered = (lines: string[], first: number) => lines.map((line, i) => `${first + i}\t${line.length > LINE_CHARS ? `${line.slice(0, LINE_CHARS)}…` : line}`);
const binary = (bytes: Buffer) => bytes.subarray(0, SNIFF_BYTES).includes(0);

function listing(scope: Scope, path: string): ToolAnswer {
  const entries = readdirSync(path, { withFileTypes: true }).map((e) => (e.isDirectory() ? `${e.name}/` : e.name)).sort();
  const more = entries.length > LIST_ENTRIES ? `\n(${entries.length - LIST_ENTRIES} more entries not shown)` : '';
  return { text: `${shown(scope, path)}/\n${entries.slice(0, LIST_ENTRIES).join('\n')}${more}` };
}

function page(lines: string[], from: number, limit: number): { text: string; end: number } {
  const out: string[] = [];
  let bytes = 0;
  let end = from;
  for (const line of numbered(lines.slice(from, from + limit), from + 1)) {
    bytes += Buffer.byteLength(line) + 1;
    if (bytes > PAGE_BYTES && out.length) break;
    out.push(line);
    end += 1;
  }
  return { text: out.join('\n'), end };
}

const readInput = z.object({
  file_path: z.string().describe('The file or folder to read, relative to the working copy or absolute inside it'),
  offset: z.number().int().min(1).optional().describe('The line to start from, counted from 1'),
  limit: z.number().int().min(1).max(READ_LINES).optional().describe(`How many lines to read, at most ${READ_LINES}`),
});
function readTool(scope: Scope): LoopTool {
  return {
    name: 'Read', parallel: true, input: readInput, inputSchema: declared(readInput),
    description: `Read a text file with line numbers (up to ${READ_LINES} lines per call; use offset to go on), an image, or the list of a folder. Read a file before you change it with Write or Edit.`,
    run: (raw) => {
      const input = readInput.parse(raw);
      const path = reach(scope, input.file_path, false);
      if (!existsSync(path)) return failed(`${input.file_path} does not exist.`);
      if (statSync(path).isDirectory()) return listing(scope, path);
      const size = statSync(path).size;
      const image = IMAGES[extname(path).toLowerCase()];
      if (image) return size > IMAGE_BYTES ? failed(`${input.file_path} is too large to show as a picture.`) : { text: `Picture ${shown(scope, path)}`, pictures: [{ type: image, data: readFileSync(path).toString('base64') }] };
      if (size > FILE_BYTES) return failed(`${input.file_path} is too large to read whole; search it with Grep or read a part with the shell.`);
      const bytes = readFileSync(path);
      if (binary(bytes)) return failed(`${input.file_path} is a binary file.`);
      scope.reads.set(path, changedAt(path));
      const lines = bytes.toString('utf8').split('\n');
      const from = (input.offset ?? 1) - 1;
      const { text, end } = page(lines, from, input.limit ?? READ_LINES);
      const more = end < lines.length ? `\n\n(The file has ${lines.length} lines; shown ${from + 1}-${end}. Read on with offset ${end + 1}.)` : '';
      return { text: (text || '(empty)') + more };
    },
  };
}

const writeInput = z.object({
  file_path: z.string().describe('The file to write, relative to the working copy'),
  content: z.string().describe('The whole new content of the file'),
});
function writeTool(scope: Scope): LoopTool {
  return {
    name: 'Write', parallel: false, input: writeInput, inputSchema: declared(writeInput),
    description: 'Write a whole file, creating its folders. An existing file must be read first; to change part of a file use Edit instead.',
    run: (raw) => {
      const input = writeInput.parse(raw);
      const path = reach(scope, input.file_path, true);
      const stale = readFirst(scope, path);
      if (stale) return failed(stale);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, input.content);
      scope.reads.set(path, changedAt(path));
      return { text: `Wrote ${input.content.split('\n').length} lines to ${shown(scope, path)}.` };
    },
  };
}

const editInput = z.object({
  file_path: z.string().describe('The file to change, relative to the working copy'),
  old_string: z.string().min(1).describe('The exact text to replace, copied from the file with its indentation'),
  new_string: z.string().describe('The text to put in its place'),
  replace_all: z.boolean().optional().describe('Replace every place old_string occurs instead of exactly one'),
});
const BOM = '﻿';
function edited(scope: Scope, path: string, input: z.infer<typeof editInput>): ToolAnswer {
  const raw = readFileSync(path, 'utf8');
  const bom = raw.startsWith(BOM);
  const body = bom ? raw.slice(BOM.length) : raw;
  const crlf = body.includes('\r\n');
  const lf = (text: string) => text.replaceAll('\r\n', '\n');
  const result = applyEdit(lf(body), lf(input.old_string), lf(input.new_string), input.replace_all === true);
  if (!result.ok) return failed(result.reason);
  writeFileSync(path, (bom ? BOM : '') + (crlf ? result.text.replaceAll('\n', '\r\n') : result.text));
  scope.reads.set(path, changedAt(path));
  const startLine = result.text.slice(0, result.first.from).split('\n').length;
  const excerpt = result.text.slice(result.first.from, result.first.to).split('\n').slice(0, EDIT_EXCERPT_LINES);
  return { text: `Edited ${shown(scope, path)}: ${result.count} ${result.count === 1 ? 'place' : 'places'}. Now from line ${startLine}:\n${numbered(excerpt, startLine).join('\n')}` };
}
function editTool(scope: Scope): LoopTool {
  return {
    name: 'Edit', parallel: false, input: editInput, inputSchema: declared(editInput),
    description: 'Replace a piece of text in a file that you have read. old_string must occur exactly once unless replace_all is set; small differences in quotes, dashes and trailing spaces are tolerated. To create a file use Write.',
    run: (raw) => {
      const input = editInput.parse(raw);
      if (input.old_string === input.new_string) return failed('old_string and new_string are the same; nothing to change.');
      const path = reach(scope, input.file_path, true);
      if (!existsSync(path)) return failed(`${input.file_path} does not exist; create it with Write.`);
      return readFirst(scope, path) ? failed(readFirst(scope, path) ?? '') : edited(scope, path, input);
    },
  };
}

async function filesUnder(scope: Scope, base: string): Promise<string[]> {
  if (statSync(base).isFile()) return [base];
  if (base === scope.cwd || base.startsWith(`${scope.cwd}/`)) {
    const listed = await git(base, 'ls-files', '-z', '--cached', '--others', '--exclude-standard');
    return listed.split('\0').filter(Boolean).map((name) => join(base, name)).filter((path) => existsSync(path));
  }
  return readdirSync(base, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !e.parentPath.split('/').some((part) => SKIPPED.has(part))).map((e) => join(e.parentPath, e.name));
}

const capped = (lines: string[], what: string) => (lines.length > FOUND_LIMIT ? `${lines.slice(0, FOUND_LIMIT).join('\n')}\n(${lines.length - FOUND_LIMIT} more ${what} not shown; narrow the search)` : lines.join('\n'));

const globInput = z.object({
  pattern: z.string().describe('A glob such as "src/**/*.ts", matched against paths relative to the folder'),
  path: z.string().optional().describe('The folder to search in; the working copy when left out'),
});
function globTool(scope: Scope): LoopTool {
  return {
    name: 'Glob', parallel: true, input: globInput, inputSchema: declared(globInput),
    description: `Find files by a glob pattern, newest first, at most ${FOUND_LIMIT}. Files git ignores are left out.`,
    run: async (raw) => {
      const input = globInput.parse(raw);
      const base = reach(scope, input.path ?? '.', false);
      const glob = new Glob(input.pattern);
      const found = (await filesUnder(scope, base)).filter((path) => glob.match(relative(base, path))).sort((a, b) => changedAt(b) - changedAt(a));
      return { text: found.length ? capped(found.map((path) => shown(scope, path)), 'files') : 'No files match.' };
    },
  };
}

const MODES = ['files_with_matches', 'content', 'count'] as const;
const grepInput = z.object({
  pattern: z.string().describe('A regular expression (JavaScript syntax)'),
  path: z.string().optional().describe('A file or folder to search; the working copy when left out'),
  glob: z.string().optional().describe('Only files whose path matches this glob, such as "*.ts"'),
  output_mode: z.enum(MODES).optional().describe('files_with_matches (default): the files; content: the matching lines with numbers; count: matches per file'),
  case_insensitive: z.boolean().optional(),
});
function matchesIn(path: string, regex: RegExp): string[] {
  const bytes = readFileSync(path);
  if (bytes.length > FILE_BYTES || binary(bytes)) return [];
  return bytes.toString('utf8').split('\n').flatMap((line, i) => (regex.test(line) ? [`${i + 1}:${line.slice(0, LINE_CHARS)}`] : []));
}
function grepTool(scope: Scope): LoopTool {
  return {
    name: 'Grep', parallel: true, input: grepInput, inputSchema: declared(grepInput),
    description: `Search file contents with a regular expression. Files git ignores are left out; at most ${FOUND_LIMIT} results.`,
    run: async (raw) => {
      const input = grepInput.parse(raw);
      let regex: RegExp;
      try { regex = new RegExp(input.pattern, input.case_insensitive ? 'i' : ''); } catch (e) { return failed(`The pattern is not a valid regular expression: ${e instanceof Error ? e.message : String(e)}`); }
      const base = reach(scope, input.path ?? '.', false);
      const glob = input.glob ? new Glob(input.glob) : null;
      const byName = !input.glob?.includes('/');
      const files = (await filesUnder(scope, base)).filter((path) => !glob || glob.match(byName ? basename(path) : relative(base, path)));
      const hits = files.map((path) => ({ path: shown(scope, path), lines: matchesIn(path, regex) })).filter((h) => h.lines.length);
      if (!hits.length) return { text: 'No matches.' };
      const mode = input.output_mode ?? 'files_with_matches';
      if (mode === 'count') return { text: capped(hits.map((h) => `${h.path}:${h.lines.length}`), 'files') };
      return { text: mode === 'content' ? capped(hits.flatMap((h) => h.lines.map((line) => `${h.path}:${line}`)), 'lines') : capped(hits.map((h) => h.path), 'files') };
    },
  };
}

export const fileTools = (scope: Scope): LoopTool[] => [readTool(scope), writeTool(scope), editTool(scope), globTool(scope), grepTool(scope)];

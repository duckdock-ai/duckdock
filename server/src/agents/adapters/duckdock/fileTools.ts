import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname } from 'node:path';
import { z } from 'zod';
import { applyEdit, type Edited } from './editMatch.js';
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
const IMAGES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };

export function declared(input: z.ZodObject): JsonObjectSchema {
  const schema = z.toJSONSchema(input, { io: 'input' });
  return { type: 'object', properties: schema.properties ?? {}, ...(schema.required?.length ? { required: schema.required } : {}) };
}

const failed = (text: string): ToolAnswer => ({ text, isError: true });
const numbered = (lines: string[], first: number) => lines.map((line, i) => `${first + i}\t${line.length > LINE_CHARS ? `${line.slice(0, LINE_CHARS)}…` : line}`);
export const binary = (bytes: Buffer) => bytes.subarray(0, SNIFF_BYTES).includes(0);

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
  offset: z.number().int().min(0).optional().describe('The line to start from, counted from 1; 0 also means the first line'),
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
      const from = Math.max((input.offset ?? 1) - 1, 0);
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
      writeFileSync(path, existsSync(path) ? fileText(readFileSync(path, 'utf8')).stored(lf(input.content)) : input.content);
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
export interface FileText { body: string; stored(text: string): string }
export function fileText(raw: string): FileText {
  const bom = raw.startsWith(BOM) ? BOM : '';
  const crlf = raw.includes('\r\n');
  return { body: raw.slice(bom.length).replaceAll('\r\n', '\n'), stored: (text) => bom + (crlf ? text.replaceAll('\n', '\r\n') : text) };
}

type Change = Omit<z.infer<typeof editInput>, 'file_path'>;
const lf = (text: string) => text.replaceAll('\r\n', '\n');
function edited(scope: Scope, path: string, changes: Change[]): ToolAnswer {
  const file = fileText(readFileSync(path, 'utf8'));
  let text = file.body;
  let last: Extract<Edited, { ok: true }> | null = null;
  for (const [i, change] of changes.entries()) {
    const result = applyEdit(text, lf(change.old_string), lf(change.new_string), change.replace_all === true);
    if (!result.ok) return failed(changes.length > 1 ? `Edit ${i + 1} of ${changes.length}: ${result.reason}\nNo edit was made.` : result.reason);
    text = result.text;
    last = result;
  }
  if (!last) return failed('No edit was given.');
  writeFileSync(path, file.stored(text));
  scope.reads.set(path, changedAt(path));
  const startLine = text.slice(0, last.first.from).split('\n').length;
  const excerpt = text.slice(last.first.from, last.first.to).split('\n').slice(0, EDIT_EXCERPT_LINES);
  const what = changes.length > 1 ? `${changes.length} edits` : `${last.count} ${last.count === 1 ? 'place' : 'places'}`;
  return { text: `Edited ${shown(scope, path)}: ${what}. ${changes.length > 1 ? 'The last one' : 'Now'} from line ${startLine}:\n${numbered(excerpt, startLine).join('\n')}` };
}

function editable(scope: Scope, asked: string): string | ToolAnswer {
  const path = reach(scope, asked, true);
  if (!existsSync(path)) return failed(`${asked} does not exist; create it with Write.`);
  const stale = readFirst(scope, path);
  return stale ? failed(stale) : path;
}

function editTool(scope: Scope): LoopTool {
  return {
    name: 'Edit', parallel: false, input: editInput, inputSchema: declared(editInput),
    description: 'Replace a piece of text in a file that you have read. old_string must occur exactly once unless replace_all is set; small differences in quotes, dashes and trailing spaces are tolerated. To create a file use Write.',
    run: (raw) => {
      const input = editInput.parse(raw);
      if (input.old_string === input.new_string) return failed('old_string and new_string are the same; nothing to change.');
      const path = editable(scope, input.file_path);
      return typeof path === 'string' ? edited(scope, path, [input]) : path;
    },
  };
}

const multiEditInput = z.object({
  file_path: z.string().describe('The file to change, relative to the working copy'),
  edits: z.array(editInput.omit({ file_path: true })).min(1).describe('The edits, applied in order, each to the text the one before it left'),
});
function multiEditTool(scope: Scope): LoopTool {
  return {
    name: 'MultiEdit', parallel: false, input: multiEditInput, inputSchema: declared(multiEditInput),
    description: 'Make several Edit changes to one file that you have read, in order and all at once: if any edit does not apply, the file is left as it was. Each edit works like Edit (old_string, new_string, replace_all).',
    run: (raw) => {
      const input = multiEditInput.parse(raw);
      const same = input.edits.findIndex((e) => e.old_string === e.new_string);
      if (same !== -1) return failed(`Edit ${same + 1}: old_string and new_string are the same; nothing to change.`);
      const path = editable(scope, input.file_path);
      return typeof path === 'string' ? edited(scope, path, input.edits) : path;
    },
  };
}

export const fileTools = (scope: Scope): LoopTool[] => [readTool(scope), writeTool(scope), editTool(scope), multiEditTool(scope)];

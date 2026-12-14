import { plain } from './editMatch.js';

export interface Chunk { oldLines: string[]; newLines: string[]; context: string | null; endOfFile: boolean }
export type Hunk =
  | { type: 'add'; path: string; contents: string }
  | { type: 'delete'; path: string }
  | { type: 'update'; path: string; moveTo: string | null; chunks: Chunk[] };

export class PatchInvalid extends Error {}

export const PATCH_TOOL = 'apply_patch';

const BEGIN = '*** Begin Patch';
const END = '*** End Patch';
const ADD = '*** Add File: ';
const DELETE = '*** Delete File: ';
const UPDATE = '*** Update File: ';
const MOVE = '*** Move to: ';
const END_OF_FILE = '*** End of File';
const CONTEXT = '@@';
const HEREDOC = /^(?:cat\s+)?<<(['"]?)(\w+)\1\s*\n([\s\S]*?)\n\2\s*$/;

const isHeader = (line: string) => line === END || line.startsWith(ADD) || line.startsWith(DELETE) || line.startsWith(UPDATE);
const invalid = (at: number, reason: string) => new PatchInvalid(`Line ${at + 1} of the patch: ${reason}`);

interface Cursor { lines: string[]; at: number; end: number }

function addHunk(c: Cursor, path: string): Hunk {
  const contents: string[] = [];
  while (c.at < c.end && !isHeader((c.lines[c.at] ?? '').trim())) {
    const line = c.lines[c.at] ?? '';
    if (!line.startsWith('+')) throw invalid(c.at, `every line of an added file starts with "+", got "${line}"`);
    contents.push(`${line.slice(1)}\n`);
    c.at += 1;
  }
  return { type: 'add', path, contents: contents.join('') };
}

function newChunk(chunks: Chunk[], context: string | null): Chunk {
  const chunk: Chunk = { oldLines: [], newLines: [], context, endOfFile: false };
  chunks.push(chunk);
  return chunk;
}

function changeLine(chunk: Chunk, line: string): boolean {
  const mark = line[0] ?? ' ';
  const text = line.slice(1);
  if (mark === ' ' || line === '') { chunk.oldLines.push(text); chunk.newLines.push(text); return true; }
  if (mark === '-') { chunk.oldLines.push(text); return true; }
  if (mark === '+') { chunk.newLines.push(text); return true; }
  return false;
}

function chunksOf(c: Cursor, path: string): Chunk[] {
  const chunks: Chunk[] = [];
  while (c.at < c.end) {
    const line = c.lines[c.at] ?? '';
    const bare = line.trimEnd();
    if (isHeader(bare)) break;
    c.at += 1;
    if (bare === END_OF_FILE) { const last = chunks.at(-1); if (last) last.endOfFile = true; continue; }
    if (bare === CONTEXT || bare.startsWith(`${CONTEXT} `)) { newChunk(chunks, bare === CONTEXT ? null : bare.slice(CONTEXT.length + 1)); continue; }
    if (!changeLine(chunks.at(-1) ?? newChunk(chunks, null), line)) throw invalid(c.at - 1, `a changed line starts with " ", "+" or "-", got "${line}"`);
  }
  const live = chunks.filter((chunk) => chunk.oldLines.length || chunk.newLines.length);
  if (!live.length) throw new PatchInvalid(`The change of ${path} has no lines.`);
  return live;
}

function updateHunk(c: Cursor, path: string): Hunk {
  const move = (c.lines[c.at] ?? '').trimEnd();
  const moveTo = move.startsWith(MOVE) ? move.slice(MOVE.length).trim() : null;
  if (moveTo !== null) c.at += 1;
  return { type: 'update', path, moveTo: moveTo || null, chunks: chunksOf(c, path) };
}

function hunkAt(c: Cursor): Hunk {
  const header = (c.lines[c.at] ?? '').trim();
  c.at += 1;
  if (header.startsWith(ADD)) return addHunk(c, header.slice(ADD.length).trim());
  if (header.startsWith(DELETE)) return { type: 'delete', path: header.slice(DELETE.length).trim() };
  if (header.startsWith(UPDATE)) return updateHunk(c, header.slice(UPDATE.length).trim());
  throw invalid(c.at - 1, `"${header}" is not a file header; use "${ADD}", "${DELETE}" or "${UPDATE}" followed by a path`);
}

export function parsePatch(text: string): Hunk[] {
  const trimmed = text.trim();
  const lines = (HEREDOC.exec(trimmed)?.[3] ?? trimmed).split('\n').map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line));
  if (lines[0]?.trim() !== BEGIN) throw new PatchInvalid(`The first line of the patch must be "${BEGIN}".`);
  if (lines.length < 2 || lines.at(-1)?.trim() !== END) throw new PatchInvalid(`The last line of the patch must be "${END}".`);
  const c: Cursor = { lines, at: 1, end: lines.length - 1 };
  const hunks: Hunk[] = [];
  while (c.at < c.end) hunks.push(hunkAt(c));
  if (!hunks.length) throw new PatchInvalid('The patch changes no file.');
  return hunks;
}

const COMPARES: ((a: string, b: string) => boolean)[] = [
  (a, b) => a === b,
  (a, b) => a.trimEnd() === b.trimEnd(),
  (a, b) => a.trim() === b.trim(),
  (a, b) => plain(a).trim() === plain(b).trim(),
];

export function seek(lines: string[], pattern: string[], start: number, endOfFile: boolean): number {
  if (!pattern.length || pattern.length > lines.length) return -1;
  const last = lines.length - pattern.length;
  const from = endOfFile ? Math.max(last, start) : start;
  for (const same of COMPARES) {
    for (let at = from; at <= last; at += 1) if (pattern.every((line, k) => same(lines[at + k] ?? '', line))) return at;
  }
  return -1;
}

type Replacement = [start: number, remove: number, insert: string[]];

function placed(lines: string[], chunk: Chunk, from: number, path: string): Replacement {
  let oldLines = chunk.oldLines;
  let newLines = chunk.newLines;
  let at = seek(lines, oldLines, from, chunk.endOfFile);
  if (at === -1 && oldLines.at(-1) === '') {
    oldLines = oldLines.slice(0, -1);
    newLines = newLines.at(-1) === '' ? newLines.slice(0, -1) : newLines;
    at = seek(lines, oldLines, from, chunk.endOfFile);
  }
  if (at === -1) throw new PatchInvalid(`These lines were not found in ${path}:\n${chunk.oldLines.join('\n')}`);
  return [at, oldLines.length, newLines];
}

export function patched(original: string, chunks: Chunk[], path: string): string {
  const lines = original.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const replacements: Replacement[] = [];
  let from = 0;
  for (const chunk of chunks) {
    if (chunk.context !== null) {
      const at = seek(lines, [chunk.context], from, false);
      if (at === -1) throw new PatchInvalid(`The context "${chunk.context}" was not found in ${path}.`);
      from = at + 1;
    }
    if (!chunk.oldLines.length) { replacements.push([lines.length, 0, chunk.newLines]); continue; }
    const replacement = placed(lines, chunk, from, path);
    replacements.push(replacement);
    from = replacement[0] + replacement[1];
  }
  for (const [start, remove, insert] of replacements.sort((a, b) => b[0] - a[0])) lines.splice(start, remove, ...insert);
  return `${lines.join('\n')}\n`;
}

export function patchPaths(text: string): string[] {
  try {
    return parsePatch(text).flatMap((hunk) => (hunk.type === 'update' && hunk.moveTo ? [hunk.path, hunk.moveTo] : [hunk.path]));
  } catch (error) {
    if (error instanceof PatchInvalid) return [];
    throw error;
  }
}

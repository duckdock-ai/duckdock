export type Sign = '+' | '-' | ' ';
export interface DiffRow { sign: Sign; text: string }
export interface FileEdit { path: string; rows: DiffRow[]; added: number; removed: number }
export interface Folded { shown: DiffRow[]; hidden: number }

const CONTEXT_ROWS = 1;
const MAX_CELLS = 250_000;
const PATCH_FILE = /^\*\*\* (Add|Update|Delete) File: (.+)$/;
const PATCH_MOVE = /^\*\*\* Move to: (.+)$/;

const linesOf = (text: string): string[] => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

function table(a: string[], b: string[]): number[][] {
  const lengths = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    const row = lengths[i] ?? [];
    const below = lengths[i + 1] ?? [];
    for (let j = b.length - 1; j >= 0; j -= 1) row[j] = a[i] === b[j] ? (below[j + 1] ?? 0) + 1 : Math.max(below[j] ?? 0, row[j + 1] ?? 0);
  }
  return lengths;
}

function aligned(a: string[], b: string[]): DiffRow[] {
  if (a.length * b.length > MAX_CELLS) return [...a.map((text): DiffRow => ({ sign: '-', text })), ...b.map((text): DiffRow => ({ sign: '+', text }))];
  const lengths = table(a, b);
  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    const left = a[i];
    const right = b[j];
    if (left !== undefined && right !== undefined && left === right) { rows.push({ sign: ' ', text: left }); i += 1; j += 1; }
    else if (left !== undefined && (right === undefined || (lengths[i + 1]?.[j] ?? 0) >= (lengths[i]?.[j + 1] ?? 0))) { rows.push({ sign: '-', text: left }); i += 1; }
    else { rows.push({ sign: '+', text: right ?? '' }); j += 1; }
  }
  return rows;
}

export function trimmed(rows: DiffRow[], context = CONTEXT_ROWS): DiffRow[] {
  const near = (at: number) => rows.slice(Math.max(0, at - context), at + context + 1).some((row) => row.sign !== ' ');
  return rows.filter((row, at) => row.sign !== ' ' || near(at));
}

export const lineDiff = (before: string, after: string): DiffRow[] => trimmed(aligned(linesOf(before), linesOf(after)));

const count = (rows: DiffRow[], sign: Sign) => rows.filter((row) => row.sign === sign).length;
const made = (path: string, rows: DiffRow[]): FileEdit => ({ path, rows, added: count(rows, '+'), removed: count(rows, '-') });
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const pairsOf = (value: unknown): { old_string: string; new_string: string }[] => (Array.isArray(value) ? value.map((one: unknown) => (one && typeof one === 'object' ? { old_string: text(Reflect.get(one, 'old_string')), new_string: text(Reflect.get(one, 'new_string')) } : { old_string: '', new_string: '' })) : []);

export function patchEdits(patch: string): FileEdit[] {
  const files: { path: string; rows: DiffRow[] }[] = [];
  for (const line of patch.split('\n')) {
    const head = PATCH_FILE.exec(line);
    const moved = PATCH_MOVE.exec(line);
    const current = files.at(-1);
    if (head) files.push({ path: head[2] ?? '', rows: [] });
    else if (moved && current) current.path = moved[1] ?? current.path;
    else if (current && /^[+\- ]/.test(line)) current.rows.push({ sign: line[0] === '+' ? '+' : line[0] === '-' ? '-' : ' ', text: line.slice(1) });
  }
  return files.map((f) => made(f.path, trimmed(f.rows)));
}

export function editsOf(tool: string, input: Record<string, unknown>): FileEdit[] {
  const path = text(input.file_path) || text(input.notebook_path);
  if (tool === 'Edit') return [made(path, lineDiff(text(input.old_string), text(input.new_string)))];
  if (tool === 'MultiEdit') return [made(path, pairsOf(input.edits).flatMap((e) => lineDiff(e.old_string, e.new_string)))];
  if (tool === 'Write') return [made(path, linesOf(text(input.content)).map((line): DiffRow => ({ sign: '+', text: line })))];
  if (tool === 'NotebookEdit') return [made(path, linesOf(text(input.new_source)).map((line): DiffRow => ({ sign: '+', text: line })))];
  if (tool === 'apply_patch') return patchEdits(text(input.input));
  return [];
}

export function fold(rows: DiffRow[], limit: number): Folded {
  if (rows.length <= limit) return { shown: rows, hidden: 0 };
  return { shown: rows.slice(0, limit), hidden: rows.length - limit };
}

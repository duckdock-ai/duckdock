import { ASK_ANSWERS, type HereAnswer, type HereAsk, type HereAskKind, type HereSessionShown, type HereStep } from '../../../server/src/here/here.shared.js';
import { theme } from '../lib/output.js';
import { cut } from '../chat/status.js';
import { MARKS, stepLine, type StepMark } from '../chat/view.js';
import { w } from '../chat/words.js';
import { editsOf, fold, type DiffRow, type FileEdit } from './diff.js';

export const FOLD_ROWS = 12;
export const TAIL_LINES = 5;
const INDENT = '  ';
const ASK_ROOM = 3;
const ROW_INDENT = '    ';
const SHOWS_OUTPUT = new Set(['Bash', 'BashSession', 'check']);
const KEYS: Record<string, number> = { y: 0, a: 1, p: 1, n: 2 };
const NOTE_OPTION = 4;

export interface Drawn { lines: string[]; whole: string[] | null }

const relative = (root: string, path: string) => (root && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path);
const PAINT: Record<DiffRow['sign'], (text: string) => string> = { '+': theme.success, '-': theme.error, ' ': theme.muted };
const rowLine = (row: DiffRow, width: number) => PAINT[row.sign](cut(`${ROW_INDENT}${row.sign} ${row.text}`, width));
const markOf = (ok: boolean | null): StepMark => (ok === null ? 'unknown' : ok ? 'ok' : 'failed');

function editLines(edit: FileEdit, mark: StepMark, root: string, width: number, name: string): Drawn {
  const counts = theme.muted(`${edit.added ? ` +${edit.added}` : ''}${edit.removed ? ` −${edit.removed}` : ''}`);
  const head = `${INDENT}${MARKS[mark]()} ${theme.heading(name)} ${relative(root, edit.path)}${counts}`;
  const folded = fold(edit.rows, FOLD_ROWS);
  const lines = [head, ...folded.shown.map((row) => rowLine(row, width))];
  if (!folded.hidden) return { lines, whole: null };
  return { lines: [...lines, theme.muted(`${ROW_INDENT}${w().here.more(folded.hidden)}`)], whole: [head, ...edit.rows.map((row) => rowLine(row, width))] };
}

export function tailLines(output: string, width: number): Drawn {
  const all = output.trimEnd().split('\n').filter((line) => line.trim());
  const shown = all.slice(-TAIL_LINES);
  const lines = shown.map((line, at) => theme.muted(cut(`${ROW_INDENT}${at ? '  ' : '└ '}${line}`, width)));
  const hidden = all.length - shown.length;
  if (!hidden) return { lines, whole: null };
  return { lines: [theme.muted(`${ROW_INDENT}${w().here.more(hidden)}`), ...lines], whole: all.map((line) => theme.muted(`${ROW_INDENT}${line}`)) };
}

export function stepLines(step: HereStep, root: string, width: number): Drawn {
  const mark = markOf(step.ok);
  const edits = step.ok === false ? [] : editsOf(step.name, step.input);
  if (edits.length) {
    const drawn = edits.map((edit) => editLines(edit, mark, root, width, step.name));
    const whole = drawn.some((d) => d.whole) ? drawn.flatMap((d) => d.whole ?? d.lines) : null;
    return { lines: drawn.flatMap((d) => d.lines), whole };
  }
  const head = cut(stepLine(`${step.name} ${JSON.stringify(step.input)}`, mark, root), width);
  if (!step.output || (step.ok !== false && !SHOWS_OUTPUT.has(step.name))) return { lines: [head], whole: null };
  const tail = tailLines(step.output, width);
  return { lines: [head, ...tail.lines], whole: tail.whole ? [head, ...tail.whole] : null };
}

export function askLines(ask: HereAsk, root: string, width: number): string[] {
  const words = w().here;
  const preview = ask.kind === 'edit' ? stepLines({ name: ask.tool, input: ask.input, ok: null, output: '' }, root, width).lines.slice(1) : [];
  const subject = ask.kind === 'edit' ? relative(root, ask.subject) : ask.subject;
  return [
    '',
    `${theme.bill('?')} ${theme.heading(words.asks[ask.kind])} ${theme.command(cut(subject, Math.max(1, width - Bun.stringWidth(words.asks[ask.kind]) - ASK_ROOM)))}`,
    ...preview,
    ...[...words.options[ask.kind], words.withNote].map((label, at) => `${INDENT}${theme.command(`${at + 1}.`)} ${label}`),
    theme.muted(words.askHint),
  ];
}

export type Reply = { kind: 'answer'; answer: HereAnswer } | { kind: 'note' } | { kind: 'message' };
export function replyOf(kind: HereAskKind, said: string): Reply {
  const word = said.trim().toLowerCase();
  if (word === String(NOTE_OPTION)) return { kind: 'note' };
  const at = /^[1-9]$/.test(word) ? Number(word) - 1 : KEYS[word];
  const answer = at === undefined ? undefined : ASK_ANSWERS[kind][at];
  return answer ? { kind: 'answer', answer } : { kind: 'message' };
}

export const optionLabel = (kind: HereAskKind, answer: HereAnswer): string => w().here.options[kind][ASK_ANSWERS[kind].indexOf(answer)] ?? answer;

export function modeLabel(session: Pick<HereSessionShown, 'mode' | 'approvals'>): string {
  const words = w().here;
  return session.approvals ? words.modeLine(words.modes[session.mode === 'edits' || session.mode === 'all' ? session.mode : 'ask']) : words.ownSandbox;
}

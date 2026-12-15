import type { HereAsk, HereSessionShown, HereStep, TurnChange } from '../../../server/src/here/here.shared.js';
import { theme } from '../lib/output.js';
import { cut } from '../chat/status.js';
import { MARKS, stepLine, type StepMark } from '../chat/view.js';
import { w } from '../chat/words.js';
import { interfaceUrl } from '../lib/env.js';
import { ruleLink } from '../../../server/src/flows/askReason.shared.js';
import { editsOf, fold, type DiffRow, type FileEdit } from './diff.js';

export const FOLD_ROWS = 12;
export const TAIL_LINES = 5;
const INDENT = '  ';
const ASK_ROOM = 3;
const ROW_INDENT = '    ';
const SHOWS_OUTPUT = new Set(['Bash', 'BashSession', 'check']);
const KEYS: Record<string, string> = { y: 'once', s: 'session', p: 'project', a: 'always', n: 'refuse' };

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
  const heading = Object.entries(words.asks).find(([kind]) => kind === ask.kind)?.[1] ?? words.askOther;
  return [
    '',
    `${theme.bill('?')} ${theme.heading(heading)} ${theme.command(cut(subject, Math.max(1, width - Bun.stringWidth(heading) - ASK_ROOM)))}`,
    ...(ask.risk ? [`${INDENT}${theme.muted(cut(words.risk(ask.risk), width - INDENT.length))}`] : []),
    `${INDENT}${theme.muted(cut(words.why(ask.reason.text), width - INDENT.length))}`,
    `${INDENT}${theme.muted(words.rule(ruleLink(interfaceUrl(), ask.project_id, ask.reason.rule_id)))}`,
    ...preview,
    ...[...ask.options.map((choice) => optionLabel(ask, choice)), words.withNote].map((label, at) => `${INDENT}${theme.command(`${at + 1}.`)} ${label}`),
    theme.muted(words.askHint(ask.options.length + 1)),
  ];
}

export type Reply = { kind: 'answer'; answer: string } | { kind: 'note' } | { kind: 'message' };
export function replyOf(ask: HereAsk, said: string): Reply {
  const word = said.trim().toLowerCase();
  if (word === String(ask.options.length + 1)) return { kind: 'note' };
  const answer = /^[1-9]$/.test(word) ? ask.options[Number(word) - 1] : ask.options.find((choice) => choice === KEYS[word]);
  return answer ? { kind: 'answer', answer } : { kind: 'message' };
}

export function optionLabel(ask: HereAsk, answer: string): string {
  const options = w().here.options;
  const pattern = ask.patterns.join(', ');
  if (answer === 'project') return options.project(pattern);
  if (answer === 'always') return options.always(pattern);
  return answer === 'once' || answer === 'session' || answer === 'refuse' ? options[answer] : answer;
}

export function modeLabel(session: Pick<HereSessionShown, 'mode' | 'approvals'>): string {
  const words = w().here;
  return session.approvals ? words.modeLine(words.modes[session.mode === 'edits' || session.mode === 'all' ? session.mode : 'ask']) : words.ownSandbox;
}

const CHANGE_MARKS: Record<TurnChange['kind'], string> = { added: '+', modified: '~', deleted: '-' };
const CHANGE_PAINT: Record<TurnChange['kind'], (text: string) => string> = { added: theme.success, modified: theme.command, deleted: theme.error };
export function undoLines(changes: TurnChange[], width: number): string[] {
  const words = w().here;
  if (!changes.length) return [theme.muted(`${INDENT}${words.undoNothing}`)];
  return ['', `${theme.bill('?')} ${theme.heading(words.undoTitle(changes.length))}`, ...changes.map((one) => `${INDENT}${CHANGE_PAINT[one.kind](CHANGE_MARKS[one.kind])} ${cut(one.path, width - INDENT.length - ASK_ROOM)}`), theme.muted(`${INDENT}${words.undoAsk}`)];
}
export const confirmsUndo = (said: string): boolean => /^(y|yes|д|да)$/i.test(said.trim());

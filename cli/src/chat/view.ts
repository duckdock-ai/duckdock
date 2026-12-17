import { z } from 'zod';
import { ranByPerson } from '../../../server/src/chat/ran.shared.js';
import { savedOf } from '../../../server/src/chat/saved.shared.js';
import { actionOf } from '../../../server/src/chat/action.shared.js';
import { proposalOf } from '../../../server/src/chat/proposal.shared.js';
import type { Draft } from '../../../server/src/platform/draft.shared.js';
import { theme } from '../lib/output.js';
import type { ChatQuestion, Line } from './client.js';
import { cut, elapsed, shortCount } from './status.js';
import type { Ink } from './markdown.js';
import { w } from './words.js';

const STEP_ROOM = 120;
const SHELL_TAIL_LINES = 8;
const INDENT = '  ';
const DASH = ' — ';
const parsed = (text: string): unknown => { try { return JSON.parse(text) as unknown; } catch { return undefined; } };

export const ink: Ink = { bold: theme.heading, italic: (t) => theme.italic(t), code: theme.command, muted: theme.muted, heading: (t) => theme.heading(theme.underline(t)) };

export type StepMark = 'ok' | 'failed' | 'open' | 'unknown';
export const MARKS: Record<StepMark, () => string> = {
  ok: () => theme.success('✓'), failed: () => theme.error('✗'), open: () => theme.warn('•'), unknown: () => theme.muted('·'),
};

const PAIR = /"(\w+)":\s*("(?:[^"\\]|\\.)*"?|[^,{}[\]]+)/g;
const partial = (raw: string): Record<string, unknown> | undefined => {
  if (!raw.startsWith('{')) return undefined;
  const pairs = [...raw.slice(1).matchAll(PAIR)].filter((m) => m.index === 0 || raw[m.index] === ',');
  return pairs.length ? Object.fromEntries(pairs.map((m) => [m[1] ?? '', String(m[2] ?? '').replace(/^"|"$/g, '')])) : undefined;
};
const valueOf = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value) ?? '');
export function stepText(text: string): { name: string; detail: string } {
  const space = text.indexOf(' ');
  const name = space < 0 ? text : text.slice(0, space);
  const raw = space < 0 ? '' : text.slice(space + 1);
  const input = parsed(raw) ?? partial(raw);
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { name, detail: raw.replace(/\s+/g, ' ') };
  const entries = Object.entries(input).filter(([, v]) => v !== '' && v !== null && v !== undefined);
  const command = entries.find(([key]) => key === 'name' || key === 'command');
  const rest = entries.filter((entry) => entry !== command).map(([key, value]) => `${key}: ${valueOf(value)}`);
  return { name: command ? `${name} ${valueOf(command[1])}` : name, detail: rest.join(', ').replace(/\s+/g, ' ') };
}

export function stepLine(text: string, mark: StepMark, root = ''): string {
  const { name, detail: said } = stepText(text);
  const detail = root ? said.replaceAll(`${root}/`, '').replaceAll(root, '.') : said;
  return `${INDENT}${MARKS[mark]()} ${theme.heading(name)}${detail ? ` ${theme.muted(detail.slice(0, STEP_ROOM))}` : ''}`;
}

export const personLine = (text: string): string[] => text.split('\n').map((line, at) => `${at ? INDENT : `${theme.command('›')} `}${line}`);

const worked = z.object({ ms: z.number(), steps: z.number(), tokens: z.number() });
const waiting = z.object({ tasks: z.array(z.object({ id: z.string(), title: z.string() })) });
const failure = z.object({ reason: z.string(), detail: z.string() });
export const decision = z.object({ task_id: z.string().optional(), summary: z.string(), options: z.array(z.object({ label: z.string(), action: z.string().optional(), comment: z.string().optional() })), chosen: z.number().nullable().optional(), outdated: z.boolean().optional(), result: z.string().optional() });

function summaryLines(text: string): string[] {
  const done = worked.safeParse(parsed(text));
  if (!done.success) return [];
  const parts = [w().worked(elapsed(done.data.ms)), done.data.steps ? w().steps(done.data.steps) : '', done.data.tokens ? w().tokens(done.data.tokens, shortCount(done.data.tokens)) : ''];
  return [theme.muted(`${INDENT}${parts.filter(Boolean).join(' · ')}`)];
}

function decisionLines(text: string): string[] {
  const found = decision.safeParse(parsed(text));
  if (!found.success) return [];
  const { summary, options, chosen, outdated, task_id: task } = found.data;
  const open = (chosen === null || chosen === undefined) && !outdated;
  return [
    `${theme.bill('◆')} ${theme.heading(w().decision(task ?? ''))}`,
    ...summary.split('\n').map((line) => `${INDENT}${line}`),
    ...options.map((o, i) => `${INDENT}${theme.command(`${i + 1}.`)} ${o.label}${o.comment ? theme.muted(` — ${o.comment}`) : ''}${chosen === i ? ` ${theme.success('✓')}` : ''}`),
    theme.muted(`${INDENT}${open ? w().decisionPick(options.length) : outdated ? w().decisionOutdated : ''}`),
  ].filter((line) => line.trim());
}

function shellLines(text: string): string[] {
  const ran = (() => { try { return ranByPerson(text); } catch { return undefined; } })();
  if (!ran) return [];
  const tail = ran.output.trimEnd().split('\n').slice(-SHELL_TAIL_LINES);
  return [`${INDENT}${ran.ok ? theme.success('✓') : theme.error('✗')} ${theme.heading(`!${ran.command}`)} ${theme.muted(elapsed(ran.ms))}`, ...tail.map((line) => theme.muted(`${INDENT}${INDENT}${line}`))];
}

const SHORT_ID = 8;
export function actionLines(text: string): string[] {
  const action = actionOf(text);
  if (!action) return [];
  const words = w().cards;
  const what = action.items.length > 1 ? words.many(action.kind, action.items.length) : words.one[action.kind] ?? action.kind;
  const head = [`${words.done[action.act] ?? action.act} ${what}`, action.by ? words.forPerson(action.by) : ''].filter(Boolean).join(' · ');
  return [`${theme.success('✓')} ${head}`, ...action.items.map((item) => `${INDENT}• ${item.title || item.id}  ${theme.muted(item.id.slice(0, SHORT_ID))}`)];
}

export function proposalLines(text: string): string[] {
  const proposal = proposalOf(text);
  if (!proposal) return [];
  const words = w().cards;
  const { items, done } = proposal;
  const refused = (done?.results ?? []).filter((one) => !one.ok).map((one) => theme.error(`${INDENT}${words.refused(one.title, one.said)}`));
  const foot = done ? theme.muted(`${INDENT}${done.by ? words.doneBy(done.by) : words.finished}`) : theme.command(`${INDENT}${words.doIt}`);
  return [
    `${theme.bill('◇')} ${theme.heading(words.proposal(items.length))}`,
    ...items.flatMap((item) => [`${INDENT}• ${item.title}`, ...(item.shown && item.shown !== item.title ? [theme.muted(`${INDENT}${INDENT}${item.shown.replace(/\s+/g, ' ')}`)] : [])]),
    ...refused,
    foot,
  ];
}

export function proposalOutcome(text: string): string[] {
  const proposal = proposalOf(text);
  if (!proposal?.done) return [];
  const words = w().cards;
  const { done } = proposal;
  const refused = done.results.filter((one) => !one.ok).map((one) => theme.error(`${INDENT}${words.refused(one.title, one.said)}`));
  return [`${theme.bill('◇')} ${theme.heading(words.proposal(proposal.items.length))} ${theme.muted(`· ${done.by ? words.doneBy(done.by) : words.finished}`)}`, ...refused];
}

const ROLES: Record<string, (text: string) => string[]> = {
  action: actionLines,
  proposal: proposalLines,
  system: (text) => [theme.muted(`${INDENT}${text}`)],
  follow_up: (text) => [theme.muted(`${INDENT}${text}`)],
  summary: summaryLines,
  decision: decisionLines,
  shell: shellLines,
  waiting: (text) => { const found = waiting.safeParse(parsed(text)); return found.success ? [`${theme.warn('⚑')} ${w().waitingYou(found.data.tasks.length)} ${found.data.tasks.map((t) => `${t.title} ${theme.muted(t.id)}`).join(', ')}`] : []; },
  failure: (text) => { const found = failure.safeParse(parsed(text)); return found.success ? [theme.error(`${INDENT}${w().leadFailed(found.data.reason)}`), theme.muted(`${INDENT}${found.data.detail}`)] : []; },
  knowledge: (text) => { const saved = savedOf(text); return saved ? [theme.muted(`${INDENT}✎ ${w().kept([...saved.pages.map((p) => p.title), ...saved.notes].join(', '))}`)] : []; },
};

export const otherLine = (line: Line): string[] => ROLES[line.role]?.(line.text) ?? [];

export function questionLines(question: ChatQuestion, width: number): string[] {
  return question.questions.flatMap((q, n) => [
    `${theme.bill('?')} ${q.header ? theme.heading(`${q.header} `) : ''}${question.questions.length > 1 ? theme.muted(`(${n + 1}/${question.questions.length}) `) : ''}${q.question.split('\n').join(`\n${INDENT}`)}`,
    ...q.options.map((o, i) => {
      const head = `${INDENT}${i + 1}. ${o.label}`;
      const room = width - Bun.stringWidth(head) - DASH.length;
      return `${INDENT}${theme.command(`${i + 1}.`)} ${o.label}${o.description && room > 0 ? theme.muted(`${DASH}${cut(o.description.replace(/\s+/g, ' '), room)}`) : ''}`;
    }),
  ]);
}

export function draftLines(draft: Draft): string[] {
  return [
    `${theme.bill('✎')} ${theme.heading(w().draftTitle(draft.items.length))}`,
    ...draft.items.flatMap((item) => [
      `${INDENT}• ${item.title || item.command}`,
      ...(item.change ? [theme.error(`${INDENT}${INDENT}- ${item.change.before.split('\n')[0] ?? ''}`), theme.success(`${INDENT}${INDENT}+ ${item.change.after.split('\n')[0] ?? ''}`)] : []),
    ]),
  ];
}

const labelAt = (question: ChatQuestion['questions'][number], n: number) => question.options[n - 1]?.label ?? '';
export function answerOf(question: ChatQuestion['questions'][number], said: string): string {
  const text = said.trim();
  if (!/^\d+(\s*,\s*\d+)*$/.test(text)) return text;
  const picked = text.split(',').map((n) => labelAt(question, Number(n.trim())));
  return picked.every(Boolean) ? picked.join(', ') : text;
}

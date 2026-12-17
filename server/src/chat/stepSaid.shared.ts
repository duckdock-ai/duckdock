import { NOT_DONE } from './proposal.shared.js';
import { stepCallOf } from './steps.shared.js';

export const SAID_KINDS = ['started', 'parked', 'changed', 'created', 'wrote', 'read', 'opened', 'openedView', 'listed', 'proposed', 'caughtUp', 'dropped', 'refreshed'] as const;
export type SaidKind = (typeof SAID_KINDS)[number];
export interface StepSaid { kind: SaidKind; task: string; title: string; view: string }

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const FIELD_IN_CUT = (key: string) => new RegExp(`"${key}":"((?:[^"\\\\]|\\\\.)*)"`);

function fieldsOf(input: string): { fields: Fields; cut: string } {
  try {
    const raw: unknown = JSON.parse(input);
    return { fields: isFields(raw) ? raw : {}, cut: '' };
  } catch { return { fields: {}, cut: input }; }
}

function reader(input: string) {
  const { fields, cut } = fieldsOf(input);
  return (key: string): string => {
    const value = fields[key];
    if (typeof value === 'string') return value;
    return cut ? FIELD_IN_CUT(key).exec(cut)?.[1] ?? '' : '';
  };
}

const COMMAND_TOOLS: Record<string, string> = { 'task.update': 'update_task', 'task.create': 'create_task', 'task.message': 'message_task', 'task.catch_up': 'task_details', 'task.catch_up_note': 'catch_up_note', 'task.drop': 'drop_task', 'pull.refresh': 'refresh_pull' };

function commandCall(input: string): { name: string; input: string } | null {
  const { fields } = fieldsOf(input);
  const named = typeof fields.name === 'string' ? COMMAND_TOOLS[fields.name] : undefined;
  return named ? { name: named, input: JSON.stringify(fields.input ?? {}) } : null;
}

const said = (kind: SaidKind, task = '', title = '', view = ''): StepSaid => ({ kind, task, title, view });
const UPDATE_KINDS: Record<string, SaidKind> = { ready: 'started', backlog: 'parked' };

function saidOf(name: string, field: (key: string) => string, made: string): StepSaid | null {
  if (name === 'update_task') return said(UPDATE_KINDS[field('status')] ?? 'changed', field('id'), field('title'));
  if (name === 'create_task') return said('created', made, field('title'));
  if (name === 'message_task') return said('wrote', field('id'));
  if (name === 'task_details') return said('read', field('id'));
  if (name === 'list_tasks') return said('listed');
  if (name === 'catch_up_note') return said('caughtUp', field('id'));
  if (name === 'drop_task') return said('dropped', field('id'));
  if (name === 'refresh_pull') return said('refreshed', field('task_id'));
  if (name === 'show') return field('task') ? said('opened', field('task')) : said('openedView', '', '', field('view'));
  return null;
}

const MADE_ID = /"id":"([0-9a-f]+)"/;

const ANSWERED_WITH_DATA = /^\s*[[{]/;
const WRITES: ReadonlySet<SaidKind> = new Set(['started', 'parked', 'changed', 'created', 'wrote', 'caughtUp', 'dropped', 'refreshed']);

export function stepSaid(text: string, output: string | null = null): StepSaid | null {
  const call = stepCallOf(text);
  const inner = call.name === 'command' ? commandCall(call.input) : null;
  const { name, input } = inner ?? call;
  const said = saidOf(name, reader(input), MADE_ID.exec(output ?? '')?.[1] ?? '');
  if (!said || output === null || !WRITES.has(said.kind) || ANSWERED_WITH_DATA.test(output)) return said;
  return output.startsWith(NOT_DONE) && said.task ? { ...said, kind: 'proposed' } : null;
}

import { onAnnounced } from '../platform/bus.js';
import { whenTaskEvent } from '../platform/lifecycle.js';
import { TASK_EVENT_NAMES, type TaskEventName } from '../shapes/taskEvents.shared.js';
import { SECOND_MS } from '../platform/units.js';
import { notePlugin } from './log.js';
import { addFlowCheck, addTaskChangeCheck, addToolGuard, type FlowDraft, type TaskChange, type TaskChangeVerdict, type ToolCall, type ToolVerdict } from '../flows/extensionPoints.js';

const CHANGES = ['task.changed', 'task.deleted', 'task.event', 'chat.message', 'flow.changed'] as const;
export type Observed = (typeof CHANGES)[number] | TaskEventName;
export const OBSERVED: readonly Observed[] = [...CHANGES, ...TASK_EVENT_NAMES];
export const GUARDED = ['tool.call', 'flow.publish', 'task.change'] as const;
export type Guarded = (typeof GUARDED)[number];

export type { FlowDraft, TaskChange, TaskChangeVerdict, ToolCall, ToolVerdict } from '../flows/extensionPoints.js';
export interface GuardShapes { 'tool.call': (call: ToolCall) => ToolVerdict | undefined | Promise<ToolVerdict | undefined>; 'flow.publish': (draft: FlowDraft) => string[] | undefined; 'task.change': (change: Readonly<TaskChange>) => TaskChangeVerdict }

const GUARD_MS = 5_000;
const observers = new Map<Observed, Map<string, (payload: unknown) => unknown>[]>(OBSERVED.map((event) => [event, []]));
const guards: { [K in Guarded]: { plugin: string; fn: GuardShapes[K] }[] } = { 'tool.call': [], 'flow.publish': [], 'task.change': [] };

function remove<T>(list: T[], item: T) { const at = list.indexOf(item); if (at >= 0) list.splice(at, 1); }
export function addObserver(plugin: string, event: Observed, fn: (payload: unknown) => unknown): () => void {
  const entry = new Map([[plugin, fn]]);
  const list = observers.get(event) ?? [];
  list.push(entry);
  return () => remove(list, entry);
}
export function addGuard<K extends Guarded>(plugin: string, event: K, fn: GuardShapes[K]): () => void {
  const entry = { plugin, fn };
  const list = guards[event] as { plugin: string; fn: GuardShapes[K] }[];
  list.push(entry);
  return () => remove(list, entry);
}

const whyOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
function tell(event: Observed, payload: unknown) {
  for (const entry of observers.get(event) ?? []) {
    for (const [plugin, fn] of entry) {
      try { void Promise.resolve(fn(payload)).catch((e: unknown) => notePlugin(plugin, `${event}: ${whyOf(e)}`)); } catch (e) { notePlugin(plugin, `${event}: ${whyOf(e)}`); }
    }
  }
}

let wired = false;
export function wireObservers(): void {
  if (wired) return;
  wired = true;
  onAnnounced({
    task: ({ task }) => tell('task.changed', { id: task.id, project_id: task.project_id, title: task.title, status: task.status, stage_id: task.stage_id, kind: task.kind, parent_id: task.parent_id, author: task.author }),
    task_deleted: ({ id }) => tell('task.deleted', { id }),
    event: ({ event }) => tell('task.event', { task_id: event.task_id, kind: event.kind, author: event.actor, text: event.text }),
    chat: ({ message }) => tell('chat.message', { project_id: message.project_id, role: message.role, text: message.text }),
    flow_edit: ({ by, pipeline }) => tell('flow.changed', { id: pipeline.id, name: pipeline.name, by }),
  });
  whenTaskEvent((name, taskId, fields) => tell(name, { task_id: taskId, ...fields }));
}

function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`did not answer within ${GUARD_MS / SECOND_MS} s`)), GUARD_MS); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export async function toolAllowed(call: ToolCall): Promise<ToolVerdict> {
  for (const { plugin, fn } of guards['tool.call']) {
    try {
      const verdict = await inTime(Promise.resolve(fn(call)));
      if (verdict && !verdict.allow) return { allow: false, reason: `${plugin}: ${verdict.reason}` };
    } catch (e) {
      notePlugin(plugin, `tool.call: ${whyOf(e)}`);
      return { allow: false, reason: `${plugin}: ${whyOf(e)}` };
    }
  }
  return { allow: true };
}

export function pluginFlowProblems(draft: FlowDraft): string[] {
  return guards['flow.publish'].flatMap(({ plugin, fn }) => {
    try { return (fn(draft) ?? []).map((problem) => `${plugin}: ${problem}`); } catch (e) {
      notePlugin(plugin, `flow.publish: ${whyOf(e)}`);
      return [`${plugin}: ${whyOf(e)}`];
    }
  });
}

function verdictOf(plugin: string, answer: unknown): { refused: string } | { fields: Record<string, unknown> } {
  if (answer instanceof Promise) return { refused: `${plugin}: a task.change guard answers at once, inside the write; it cannot wait` };
  if (!answer || typeof answer !== 'object') return { fields: {} };
  if ('refuse' in answer) return { refused: `${plugin}: ${String(answer.refuse)}` };
  const fields = 'fields' in answer && answer.fields && typeof answer.fields === 'object' ? Object.entries(answer.fields) : [];
  const foreign = fields.find(([key]) => !key.startsWith(`${plugin}.`));
  if (foreign) return { refused: `${plugin}: a task.change guard may set only its own fields, not "${foreign[0]}"` };
  return { fields: Object.fromEntries(fields) };
}
export function pluginTaskChange(change: TaskChange): { refused: string } | { fields: Record<string, unknown> } {
  let fields: Record<string, unknown> = {};
  for (const { plugin, fn } of guards['task.change']) {
    let verdict: { refused: string } | { fields: Record<string, unknown> };
    try { verdict = verdictOf(plugin, fn(Object.freeze({ ...change, fields: { ...change.fields, ...fields } }))); } catch (e) {
      notePlugin(plugin, `task.change: ${whyOf(e)}`);
      verdict = { refused: `${plugin}: ${whyOf(e)}` };
    }
    if ('refused' in verdict) return verdict;
    fields = { ...fields, ...verdict.fields };
  }
  return { fields };
}

addToolGuard(toolAllowed);
addTaskChangeCheck(pluginTaskChange);
addFlowCheck(pluginFlowProblems);

import { createTask, getTask, listTasks, setTask, type Task } from '../db.js';
import { m } from '../platform/i18n.js';

export const MAX_CALL_DEPTH = 6;
export const MAX_TASKS_FROM_ONE = 200;

export class ChildrenRefused extends Error {}

export interface ChildSpec { title: string; pipeline_id: string | null; author: string; description?: string; inputs?: string }

function chainOf(task: Task): Task[] {
  const chain = [task];
  const seen = new Set([task.id]);
  for (let at = getTask(task.called_by ?? ''); at && !seen.has(at.id); at = getTask(at.called_by ?? '')) {
    chain.push(at);
    seen.add(at.id);
  }
  return chain;
}

function countUnder(rootId: string): number {
  const children = new Map<string, string[]>();
  for (const one of listTasks()) if (one.called_by) children.set(one.called_by, [...(children.get(one.called_by) ?? []), one.id]);
  const seen = new Set<string>();
  const queue = [...(children.get(rootId) ?? [])];
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    if (seen.has(id)) continue;
    seen.add(id);
    queue.push(...(children.get(id) ?? []));
  }
  return seen.size;
}

export function childrenRefusal(parent: Task, step: string, adding: number): string | null {
  const chain = chainOf(parent);
  const depth = chain.length;
  if (depth >= MAX_CALL_DEPTH) return m().callTooDeep(step, depth + 1, MAX_CALL_DEPTH);
  const root = chain.at(-1) ?? parent;
  const made = countUnder(root.id);
  if (made + adding > MAX_TASKS_FROM_ONE) return m().callTooMany(step, made, adding, MAX_TASKS_FROM_ONE);
  return null;
}

export function createChildren(parent: Task, step: string, specs: ChildSpec[]): Task[] {
  const refusal = childrenRefusal(parent, step, specs.length);
  if (refusal) throw new ChildrenRefused(refusal);
  return specs.map((spec) => {
    const child = createTask({ project_id: parent.project_id, title: spec.title, description: spec.description ?? '', pipeline_id: spec.pipeline_id, author: spec.author });
    return setTask(child.id, { called_by: parent.id, ...(spec.inputs !== undefined ? { inputs: spec.inputs } : {}) }) ?? child;
  });
}

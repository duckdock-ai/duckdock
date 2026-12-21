import { z } from 'zod';
import type { RunRow, StepRow, TaskRow } from '../metrics.js';

const DONE = 'done';
const EPIC = 'epic';
const CONFLICT = 'conflict';
const PLAIN_ACCEPT = 'accept';
const ids = z.array(z.string());

export const queueShape = z.object({
  tasks: z.number(),
  done: z.number(),
  dependent: z.number(),
  deps_checked: z.number(),
  deps_broken: z.array(z.string()),
  conflicts: z.number(),
  conflicts_by_agent: z.number(),
  conflicts_left: z.number(),
  asks: z.number(),
  for_me: z.number(),
  attention: z.number(),
  waits: z.record(z.string(), z.number()),
});
export type QueueFacts = z.infer<typeof queueShape>;

export interface Asked { roundtrips: number; waits: Record<string, number> }
type Facts = { tasks: Pick<TaskRow, 'id' | 'title' | 'status' | 'kind' | 'needs'>[]; runs: Pick<RunRow, 'task_id' | 'started' | 'ended'>[]; steps: Pick<StepRow, 'task_id' | 'outcome' | 'ended'>[] };

const needsOf = (text: string): string[] => { try { return ids.parse(JSON.parse(text)); } catch { return []; } };
const latest = (xs: (number | null)[]): number => Math.max(-Infinity, ...xs.flatMap((x) => (x === null ? [] : [x])));

function finishedAt(snap: Facts, task: Facts['tasks'][number]): number {
  if (task.status !== DONE) return Infinity;
  const ended = latest([...snap.steps.filter((s) => s.task_id === task.id).map((s) => s.ended), ...snap.runs.filter((r) => r.task_id === task.id).map((r) => r.ended)]);
  return Number.isFinite(ended) ? ended : Infinity;
}

function brokenNeeds(snap: Facts): { checked: number; broken: string[] } {
  const byId = new Map(snap.tasks.map((t) => [t.id, t]));
  let checked = 0;
  const broken: string[] = [];
  for (const task of snap.tasks) {
    const started = snap.runs.filter((r) => r.task_id === task.id).map((r) => r.started);
    if (!started.length) continue;
    const first = Math.min(...started);
    for (const need of needsOf(task.needs).flatMap((id) => byId.get(id) ?? [])) {
      checked += 1;
      if (first < finishedAt(snap, need)) broken.push(`"${task.title}" started before "${need.title}" was done`);
    }
  }
  return { checked, broken };
}

export function queueFacts(snap: Facts, asked: Asked): QueueFacts {
  const work = snap.tasks.filter((t) => t.kind !== EPIC);
  const deps = brokenNeeds(snap);
  const conflicted = new Set(snap.steps.filter((s) => s.outcome === CONFLICT).flatMap((s) => (s.task_id ? [s.task_id] : [])));
  const settled = work.filter((t) => conflicted.has(t.id) && t.status === DONE).length;
  const waited = Object.values(asked.waits).reduce((sum, n) => sum + n, 0);
  return {
    tasks: work.length,
    done: work.filter((t) => t.status === DONE).length,
    dependent: work.filter((t) => needsOf(t.needs).length > 0).length,
    deps_checked: deps.checked,
    deps_broken: deps.broken,
    conflicts: conflicted.size,
    conflicts_by_agent: settled,
    conflicts_left: conflicted.size - settled,
    asks: asked.roundtrips,
    for_me: waited,
    attention: asked.roundtrips + waited - (asked.waits[PLAIN_ACCEPT] ?? 0),
    waits: asked.waits,
  };
}

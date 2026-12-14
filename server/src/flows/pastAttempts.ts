import { type Stage, type Task } from '../db.js';
import { m } from '../platform/i18n.js';
import { DAY_MS, HOUR_MS } from '../platform/units.js';
import { taskRuns } from './flow.js';
import { neededResults } from './handoff.js';

export const ATTEMPTS_SHOWN = 3;
export const ATTEMPT_NOTE_CHARS = 600;

const cut = (text: string): string => (text.length > ATTEMPT_NOTE_CHARS ? `${text.slice(0, ATTEMPT_NOTE_CHARS)}…` : text);
const ageOf = (ms: number) => (ms >= DAY_MS ? { days: Math.floor(ms / DAY_MS) } : { hours: Math.max(1, Math.round(ms / HOUR_MS)) });

export function pastAttempts(task: Task, stage: Pick<Stage, 'id'>, now: number): string {
  const past = taskRuns(task.id).flatMap((run) => run.steps).filter((step) => step.node_id === stage.id && step.ended !== null && step.status !== 'done' && step.status !== 'running').slice(-ATTEMPTS_SHOWN);
  if (!past.length) return '';
  const lines = past.map((step) => m().attemptLine(step.status, step.outcome ?? '', cut(step.note.trim())));
  const handed = neededResults(task).map((need) => m().handoffAge(need.title, ageOf(now - need.updated)));
  return m().attemptsBrief(lines, handed);
}

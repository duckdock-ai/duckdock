import { RESUME_AFTER_RESTART, addEvent, getTask, inputAdded, listTasks, markRunsInterrupted, movedBy, releaseAllRuns, setTask, type Task } from '../db.js';
import { when } from '../platform/lifecycle.js';
import { m } from '../platform/i18n.js';
import { PERFORMER } from '../shapes/performers.shared.js';
import { MOVER } from '../shapes/taskMoves.shared.js';
import { stepInterrupted } from './flow.js';

export const MAX_RESUMES = 3;

interface Said { why: string; resumed: string; stepResumed: (step: string) => string }
const interrupted = (task: Task | undefined): task is Task => task?.status === 'running' && task.wake === null;
const restarted = (): Said => ({ why: m().whyServerRestarted, resumed: m().resumedAfterRestart, stepResumed: m().stepResumedAfterRestart });
const restored = (): Said => ({ why: m().whyRestored, resumed: m().resumedAfterRestore, stepResumed: m().stepResumedAfterRestore });

when('rowsRestored', ({ table, keys }) => {
  if (table !== 'tasks') return;
  for (const key of keys) { const task = typeof key.id === 'string' ? getTask(key.id) : undefined; if (interrupted(task)) resume(task, restored()); }
});

export function recoverInterrupted(): void {
  markRunsInterrupted();
  releaseAllRuns();
  for (const task of listTasks().filter(interrupted)) resume(task, restarted());
}

function resume(task: Task, said: Said): void {
  const cut = stepInterrupted(task.id);
  const byAgent = !cut || cut.performer === PERFORMER.agent;
  const step = cut?.name ?? '';
  const why = { by: MOVER.dock, why: said.why };
  if (cut && cut.times >= MAX_RESUMES) {
    addEvent(task.id, 'system', 'dock', m().stepCutTooOften(step, cut.times));
    movedBy(task.id, why, () => setTask(task.id, { status: 'blocked', activity: '' }));
    return;
  }
  addEvent(task.id, 'system', 'dock', byAgent ? said.resumed : said.stepResumed(step));
  movedBy(task.id, why, () => setTask(task.id, { status: 'ready', activity: '', ...(byAgent ? { pending_input: inputAdded(task.id, RESUME_AFTER_RESTART) } : {}) }, false));
}

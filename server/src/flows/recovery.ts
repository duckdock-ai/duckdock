import { RESUME_AFTER_RESTART, addEvent, inputAdded, listTasks, markRunsInterrupted, movedBy, releaseAllRuns, setTask } from '../db.js';
import { m } from '../platform/i18n.js';
import { PERFORMER } from '../shapes/performers.shared.js';
import { MOVER } from '../shapes/taskMoves.shared.js';
import { stepInterrupted } from './flow.js';

export const MAX_RESUMES = 3;

export function recoverInterrupted(): void {
  markRunsInterrupted();
  releaseAllRuns();
  for (const task of listTasks().filter((one) => one.status === 'running' && one.wake === null)) {
    const cut = stepInterrupted(task.id);
    const byAgent = !cut || cut.performer === PERFORMER.agent;
    const step = cut?.name ?? '';
    const why = { by: MOVER.dock, why: m().whyServerRestarted };
    if (cut && cut.times >= MAX_RESUMES) {
      addEvent(task.id, 'system', 'dock', m().stepCutTooOften(step, cut.times));
      movedBy(task.id, why, () => setTask(task.id, { status: 'blocked', activity: '' }));
      continue;
    }
    addEvent(task.id, 'system', 'dock', byAgent ? m().resumedAfterRestart : m().stepResumedAfterRestart(step));
    movedBy(task.id, why, () => setTask(task.id, { status: 'ready', activity: '', ...(byAgent ? { pending_input: inputAdded(task.id, RESUME_AFTER_RESTART) } : {}) }, false));
  }
}

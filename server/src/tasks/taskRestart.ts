import { queueChanged } from '../platform/lifecycle.js';
import { z } from 'zod';
import { addEvent, getTask, movedBy, setTask } from '../db.js';
import { CommandError, actorName, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { flowOf } from '../flows/flow.js';
import { byHuman } from '../shapes/performers.shared.js';
import { stepType } from '../flows/steps.js';
import { stopRun } from '../flows/agentRun.js';
import { reach } from './reach.js';
import { moverOf } from './taskCommands.js';

export const taskRestartAt = define({
  name: 'task.restart_at',
  effect: 'write',
  description: 'Start a task again from a named step of its pipeline, on the version it runs on: it is stopped if running, stands on that step and goes into the queue, or waits for the person when the step is theirs. rounds: reset (the default) counts rework rounds from zero again, keep leaves them.',
  input: z.object({ id: z.string(), step: z.string().trim().min(1), rounds: z.enum(['reset', 'keep']).default('reset') }),
  run: ({ id, step, rounds }, actor) => {
    const task = reach(id, actor);
    const stages = flowOf(task)?.stages ?? [];
    const stage = stages.find((one) => one.name.toLowerCase() === step.toLowerCase());
    if (!stage) throw new CommandError('invalid', m().restartNoStep(step, stages.map((one) => one.name).join(', ')));
    if (task.status === 'running') stopRun(task.id);
    const person = byHuman(stepType(stage.kind));
    movedBy(task.id, { by: moverOf(actor), why: '' }, () => setTask(task.id, { stage_id: stage.id, status: person ? 'review' : 'ready', activity: '', wake: null, pending_input: '', ...(rounds === 'reset' ? { loops: 0 } : {}) }));
    addEvent(task.id, 'system', 'dock', m().restartedAt(actorName(actor), stage.name));
    queueChanged();
    return getTask(task.id);
  },
});

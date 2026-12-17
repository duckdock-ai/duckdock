import { z } from 'zod';
import { AUTONOMIES, addEvent, epicTasks, getTask, listTasks, setTask, taskReport, type Autonomy, type Task } from '../db.js';
import { CommandError, define, personOf, run, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { personStage, personSteps } from '../flows/dispatcher.js';
import { gateOf } from '../flows/gate.js';
import { afterRules } from '../flows/rules.js';
import { mayDecide } from '../people/deciders.js';
import { actingFor, signedBy } from '../people/people.ee.js';
import { DECIDER_SETTING } from '../shapes/decider.shared.js';
import { AUTONOMOUS, governingOf } from '../shapes/autonomy.shared.js';
import { reach } from './reach.js';
import { taskApprove } from './reviewCommands.js';

const governing = (task: Task): Task | undefined => governingOf(task, getTask);

function stepsUnder(task: Task): Task[] {
  return task.kind === 'epic' ? epicTasks(task.id) : [task];
}

function mayRunAlone(task: Task, actor: Actor): void {
  for (const one of stepsUnder(task)) {
    const step = personSteps(one).find((stage) => !mayDecide(stage.settings?.[DECIDER_SETTING], actor));
    if (step) throw new CommandError('forbidden', m().autonomyNotYours(step.name, one.title));
  }
}

export const taskSetAutonomy = define({
  name: 'task.set_autonomy',
  effect: 'write',
  description: 'Say how a task or an epic goes through the person steps of its pipeline. supervised (the default): a step that waits for a person waits. autonomous: the pipeline goes on to the end and calls a person only when a check fails, the criteria are not met or a step has no way on; a person step is passed on behalf of whoever set it, so it needs the right to decide every person step of the route. On an epic it holds for every task of the epic that has no setting of its own; inherit (empty) on a task follows its epic.',
  input: z.object({ id: z.string(), autonomy: z.enum([...AUTONOMIES, 'inherit']) }),
  run: (input, actor): Task => {
    const task = reach(input.id, actor);
    const autonomy: Autonomy = input.autonomy === 'inherit' ? '' : input.autonomy;
    if (autonomy === AUTONOMOUS) mayRunAlone(task, actor);
    setTask(task.id, { autonomy, autonomy_by: autonomy === AUTONOMOUS ? signedBy(personOf(actor)) : '' });
    addEvent(task.id, 'system', 'dock', m().autonomySet(m().autonomyNames[autonomy || 'inherit'] ?? '', personOf(actor)?.name ?? m().moverPerson));
    for (const one of stepsUnder(task)) void goOnAlone(one.id);
    return getTask(task.id) ?? task;
  },
  touches: ({ id }) => [{ kind: 'task', id, act: 'changes' }],
});

function passesAlone(task: Task): boolean {
  const gate = gateOf(task);
  return !!personStage(task) && !taskReport(task).held && !gate.holds.length && gate.state !== 'unsatisfied';
}

async function goOnAlone(taskId: string): Promise<void> {
  const task = getTask(taskId);
  const owner = task && governing(task);
  if (!task || !owner || owner.autonomy !== AUTONOMOUS || task.status !== 'review' || !passesAlone(task)) return;
  const person = actingFor(owner.autonomy_by);
  const actor: Actor = { kind: 'rule', name: m().autonomyRule, ruleId: '', projectId: task.project_id, by: person.name, decides: true, event: {}, person };
  try { await run(taskApprove, { id: task.id }, actor); } catch (e) {
    if (!(e instanceof CommandError)) throw e;
    addEvent(task.id, 'system', 'dock', m().autonomyStopped(e.message));
  }
}

afterRules('task.waits', goOnAlone);

export function goOnAloneAtStart(): void {
  for (const task of listTasks().filter((one) => one.status === 'review')) {
    void goOnAlone(task.id).catch((e: unknown) => console.error('duckdock autonomy failed:', e instanceof Error ? e.message : String(e)));
  }
}

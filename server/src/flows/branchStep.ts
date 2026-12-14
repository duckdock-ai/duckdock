import { addEvent, getPipeline, setTask, type Stage, type Task } from '../db.js';
import { CommandError } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { childFor, eachFailedInput, ended, later, outputOf, startAll, thisStep, valuesFor } from './callStep.js';
import { flowOf } from './flow.js';
import { PASS } from '../shapes/pipeline.shared.js';
import { type StepResult, ends, holds } from '../shapes/stepResult.shared.js';
import { stopRun } from './agentRun.js';

const MAX_BRANCHES = 8;
const flowIds = (stage: Stage) => (stage.settings?.flows ?? '').split(',').map((one) => one.trim()).filter(Boolean);

function startBranches(task: Task, stage: Stage): StepResult {
  const pipelines = flowIds(stage).flatMap((id) => getPipeline(id) ?? []);
  if (!pipelines.length) return holds(m().branchesNotSet(stage.name));
  if (pipelines.length > MAX_BRANCHES) return holds(m().branchesTooMany(stage.name, MAX_BRANCHES));
  let children: Task[];
  try {
    children = pipelines.map((pipeline) => childFor(task, stage, pipeline.id, m().callTitle(task.title, pipeline.name), valuesFor(flowOf({ pipeline_id: pipeline.id, run_id: null })?.inputs ?? null, stage, task)));
  } catch (e) { if (e instanceof CommandError) return holds(m().callInputs(stage.name, e.message)); throw e; }
  addEvent(task.id, 'system', 'dock', m().branchesStarted(stage.name, children.length));
  return startAll(task, children);
}

function stopRest(children: Task[]) {
  for (const child of children.filter((one) => !ended(one))) {
    stopRun(child.id);
    setTask(child.id, { status: 'blocked', activity: '' });
    addEvent(child.id, 'system', 'dock', m().branchNotNeeded);
  }
}

export function branchStep(task: Task, stage: Stage): StepResult {
  const children = thisStep(task);
  if (!children.length) return startBranches(task, stage);
  const done = children.filter((one) => one.status === 'done');
  const output = { branches: children.map((one) => ({ ...outputOf(one), done: one.status === 'done' })) };
  if (stage.settings?.join === 'any' && done[0]) { stopRest(children); return ends(PASS, { note: m().branchesAnyDone(stage.name, done[0].title), output }); }
  const over = children.filter(ended);
  if (over.length < children.length) { setTask(task.id, { activity: m().eachWaits(over.length, children.length) }, false); return later(task.id); }
  const failed = children.filter((one) => one.status !== 'done');
  if (failed.length) return ends('fail', { note: m().branchesFailed(stage.name, failed.length, children.length), input: eachFailedInput(failed.map((one) => `${one.title} (${one.id})`).join(', ')), output });
  return ends(PASS, { note: m().branchesDone(stage.name, children.length), output });
}

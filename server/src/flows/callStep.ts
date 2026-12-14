import { z } from 'zod';
import { taskValues } from '../fields/taskExtensions.js';
import { addEvent, flowStore, getPipeline, getTask, listTasks, setTask, type Stage, type Task } from '../db.js';
import { CommandError } from '../platform/command.js';
import { checkedValues } from '../platform/fieldCheck.js';
import { fieldsOf, type Field, type FieldValues } from '../platform/fields.shared.js';
import { m } from '../platform/i18n.js';
import { when } from '../platform/lifecycle.js';
import { ACTION_INPUT } from '../services/services.shared.js';
import { taskInputs } from '../fields/inputFiles.js';
import { flowOf, stepStarted } from './flow.js';
import { PASS } from '../shapes/pipeline.shared.js';
import { type StepResult, ends, holds, waitsInPlace } from '../shapes/stepResult.shared.js';
import { INPUT_VALUE, PROP_VALUE } from '../shapes/stepValues.shared.js';
import { withTask } from './stepText.js';
import { readJson } from '../platform/stored.js';
import { present } from '../platform/present.shared.js';
import { ChildrenRefused, createChildren, type ChildSpec } from './childTasks.js';

export const eachFailedInput = (tasks: string) => `Did not get to the end: ${tasks}. See their events.`;
export const callFailedInput = (child: string, id: string) => `The called task "${child}" (${id}) stopped or was archived. See its events.`;

const MINUTE_MS = 60_000;
const CALL_CHECK_MINUTES = 10;
const WHOLE = new RegExp(`^\\{\\{(${INPUT_VALUE.replace('.', '\\.')}|${PROP_VALUE.replace('.', '\\.')})\\.([\\w-]+(?:\\.[\\w-]+)?)\\}\\}$`);
const NUMERIC = new Set<Field['kind']>(['number', 'integer']);
const MAX_EACH = 50;

function valueFor(field: Field, written: string, task: Task): unknown {
  const whole = WHOLE.exec(written.trim());
  if (whole) return (whole[1] === INPUT_VALUE ? taskInputs(task) : taskValues(task))[whole[2] ?? ''];
  const text = withTask(written, task).trim();
  if (!text) return undefined;
  if (NUMERIC.has(field.kind)) return Number(text);
  if (field.kind === 'boolean') return text === 'true' || text === 'yes';
  if (field.kind === 'choices' || field.kind === 'files') return text.split(',').map((one) => one.trim()).filter(Boolean);
  return text;
}

export function valuesFor(form: unknown, stage: Stage, task: Task, item?: { field: string; value: unknown }): FieldValues {
  const values = Object.fromEntries(fieldsOf(form, 'en').map((field) => [field.id, item?.field === field.id ? item.value : valueFor(field, stage.settings?.[`${ACTION_INPUT}${field.id}`] ?? '', task)]).filter(([, value]) => value !== undefined));
  return checkedValues(form, values);
}

function listFor(written: string, task: Task): unknown[] {
  const whole = WHOLE.exec(written.trim());
  const raw: unknown = whole ? (whole[1] === INPUT_VALUE ? taskInputs(task) : taskValues(task))[whole[2] ?? ''] : withTask(written, task).trim();
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'string' || !raw) return raw === undefined || raw === '' ? [] : [raw];
  return readJson(raw, z.array(z.unknown())) ?? lines(raw);
}
const lines = (text: string): string[] => (text.includes('\n') ? text.split('\n') : text.split(',')).map((one) => one.trim()).filter(Boolean);

export const calledBy = (task: Pick<Task, 'id'>): Task[] => listTasks().filter((one) => one.called_by === task.id);
export const thisStep = (task: Task): Task[] => calledBy(task).filter((one) => one.created >= stepStarted(task.id));
const childOf = (task: Task): Task | undefined => thisStep(task).at(-1);
export const ended = (one: Task) => one.status === 'done' || one.status === 'blocked' || !!one.archived;
const missed = new Set<string>();
export const forgetMissed = (taskId: string): boolean => missed.delete(taskId);
export const wake = { tick: (): void => undefined };
function caughtUp(taskId: string): void {
  if (!missed.delete(taskId)) return;
  setTask(taskId, { wake: Date.now() }, false);
  wake.tick();
}
export const later = (taskId: string, then: () => void = () => undefined): StepResult => (waitsInPlace(Date.now() + CALL_CHECK_MINUTES * MINUTE_MS, () => { then(); caughtUp(taskId); }));

export function outputOf(child: Task): Record<string, unknown> {
  const steps = child.run_id ? flowStore.steps(child.run_id) : [];
  const read = (text: string): unknown => readJson(text, z.unknown(), text);
  return { task: child.id, title: child.title, inputs: taskInputs(child), steps: Object.fromEntries(steps.filter((s) => s.status === 'done').map((s) => [s.name, s.output ? read(s.output) : s.note])) };
}

export const childSpec = (stage: Stage, pipelineId: string, title: string, values: FieldValues): ChildSpec => ({ title, pipeline_id: pipelineId, author: stage.name, inputs: JSON.stringify(values) });
export function refusedOrMade(task: Task, stage: Stage, specs: () => ChildSpec[]): Task[] | StepResult {
  try { return createChildren(task, stage.name, specs()); }
  catch (e) {
    if (e instanceof CommandError) return holds(m().callInputs(stage.name, e.message));
    if (e instanceof ChildrenRefused) return holds(e.message);
    throw e;
  }
}
export const startAll = (task: Task, children: Task[]): StepResult => later(task.id, () => { setTask(task.id, { activity: m().eachWaits(0, children.length) }, false); for (const child of children) setTask(child.id, { status: 'ready' }); wake.tick(); });

function started(task: Task, stage: Stage): StepResult {
  const flowId = stage.settings?.flow ?? '';
  const pipeline = getPipeline(flowId);
  if (!pipeline) return holds(m().callNotSet(stage.name));
  const made = refusedOrMade(task, stage, () => [childSpec(stage, pipeline.id, m().callTitle(task.title, pipeline.name), valuesFor(flowOf({ pipeline_id: pipeline.id, run_id: null })?.inputs ?? null, stage, task))]);
  if (!Array.isArray(made)) return made;
  const child = present(made[0], 'called task');
  addEvent(task.id, 'system', 'dock', m().callStarted(stage.name, child.title));
  return later(task.id, () => { setTask(task.id, { activity: m().callWaits(child.title) }, false); setTask(child.id, { status: 'ready' }); wake.tick(); });
}

export function callStep(task: Task, stage: Stage): StepResult {
  forgetMissed(task.id);
  const child = childOf(task);
  if (!child) return started(task, stage);
  if (child.status === 'done') return ends(PASS, { note: m().callDone(stage.name, child.title), output: outputOf(child) });
  if (child.status === 'blocked' || child.archived) return ends('fail', { note: m().callFailed(stage.name, child.title), input: callFailedInput(child.title, child.id) });
  setTask(task.id, { activity: child.status === 'review' ? m().callWaitsPerson(child.title) : m().callWaits(child.title) }, false);
  return later(task.id);
}

function wakeCaller(taskId: string, tick: () => void): void {
  const caller = getTask(getTask(taskId)?.called_by ?? '');
  if (!caller || !LIVE.has(caller.status)) return;
  if (caller.status === 'running' && !caller.wake) { missed.add(caller.id); return; }
  if (!caller.wake) return;
  setTask(caller.id, { wake: Date.now() }, false);
  tick();
}

const LIVE = new Set<Task['status']>(['ready', 'running']);
function stopCalled(taskId: string, stop: (taskId: string) => boolean): void {
  for (const child of calledBy({ id: taskId }).filter((one) => LIVE.has(one.status))) {
    stop(child.id);
    setTask(child.id, { status: 'blocked', activity: '' });
    addEvent(child.id, 'system', 'dock', m().callerStopped);
  }
}

export function watchCalls(tick: () => void, stop: (taskId: string) => boolean): void {
  wake.tick = tick;
  when('runOver', ({ taskId, how }) => { wakeCaller(taskId, tick); if (how !== 'done') stopCalled(taskId, stop); });
  when('taskFailed', ({ taskId }) => wakeCaller(taskId, tick));
}

function startedEach(task: Task, stage: Stage): StepResult {
  const pipeline = getPipeline(stage.settings?.flow ?? '');
  if (!pipeline) return holds(m().callNotSet(stage.name));
  const items = listFor(stage.settings?.list ?? '', task);
  if (!items.length) return ends(PASS, { note: m().eachEmpty(stage.name), output: { items: [] } });
  if (items.length > MAX_EACH) return holds(m().eachTooMany(stage.name, items.length, MAX_EACH));
  const form = flowOf({ pipeline_id: pipeline.id, run_id: null })?.inputs ?? null;
  const children = refusedOrMade(task, stage, () => items.map((value, at) => childSpec(stage, pipeline.id, m().eachTitle(task.title, pipeline.name, at + 1, items.length), valuesFor(form, stage, task, { field: stage.settings?.item ?? '', value }))));
  if (!Array.isArray(children)) return children;
  addEvent(task.id, 'system', 'dock', m().eachStarted(stage.name, children.length, pipeline.name));
  return startAll(task, children);
}

export function eachStep(task: Task, stage: Stage): StepResult {
  forgetMissed(task.id);
  const children = thisStep(task);
  if (!children.length) return startedEach(task, stage);
  const done = children.filter(ended);
  if (done.length < children.length) { setTask(task.id, { activity: m().eachWaits(done.length, children.length) }, false); return later(task.id); }
  const failed = children.filter((one) => one.status !== 'done');
  const output = { items: children.map((one) => ({ ...outputOf(one), done: one.status === 'done' })) };
  if (failed.length) return ends('fail', { note: m().eachFailed(stage.name, failed.length, children.length), input: eachFailedInput(failed.map((one) => `${one.title} (${one.id})`).join(', ')), output });
  return ends(PASS, { note: m().eachDone(stage.name, children.length), output });
}

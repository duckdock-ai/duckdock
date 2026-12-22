import './kit/core.js';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { END, START, createAgent, createPipeline, createProject, createTask, getTask, listEvents, listProjects, readyTasks, runningTasks, setSetting, setTask, type Stage, type Task } from '../src/db.js';
import { tick } from '../src/flows/dispatcher.js';
import { PASS } from '../src/flows/steps.js';
import { STEP } from '../src/shapes/steps.shared.js';
import { MACHINE_SLOTS_MAX, MACHINE_SLOTS_MIN, MEMORY_RECHECK_MS, measureMemoryWith, sampleMemory, slotsByMemory } from '../src/flows/machineSlots.js';
import { availableMemory } from '../src/platform/machine.js';
import { m } from '../src/platform/i18n.js';
import { GIB } from '../src/platform/units.js';
import { until } from './kit/wait.js';
import { run } from '../src/platform/command.js';
import { configSet } from '../src/settings/config.js';

const SETTLE_MS = 30_000;
const PLENTY = 64 * GIB;
const SCARCE = GIB / 2;
const folders: string[] = [];
let free = PLENTY;
let failing = false;

beforeAll(async () => {
  measureMemoryWith(async () => { if (failing) throw new Error('no reading'); return free; });
  await sampleMemory();
});
afterAll(() => { measureMemoryWith(availableMemory); for (const one of folders) rmSync(one, { recursive: true, force: true }); });
async function machineAtRest() {
  const park = () => { for (const p of listProjects()) for (const t of [...readyTasks(p.id), ...runningTasks(p.id)]) setTask(t.id, { status: 'backlog' }); };
  await until(async () => { park(); return listProjects().every((p) => runningTasks(p.id).length === 0) ? true : undefined; }, SETTLE_MS, 'the runs to end');
}
beforeEach(machineAtRest);
afterEach(async () => {
  for (const key of ['machine_slots', 'machine_own_steps', 'memory_floor_mb']) setSetting(key, '');
  setSetting('machine_checks', '1');
  free = PLENTY;
  failing = false;
  await sampleMemory();
  await machineAtRest();
});

const agent = createAgent({ name: 'Worker', runtime: 'claude-code' });
function projectWith(name: string, slots: number) {
  const folder = mkdtempSync(join(tmpdir(), 'duckdock-machine-'));
  folders.push(folder);
  return createProject({ name, repo_path: folder, base_branch: 'main', slots });
}
function queue(projectId: string, title: string, priority?: string): Task {
  const task = createTask({ project_id: projectId, title, agent_id: agent.id });
  return setTask(task.id, { status: 'ready', ...(priority ? { props: JSON.stringify({ priority }) } : {}) }) ?? task;
}
const statusOf = (task: Task) => getTask(task.id)?.status;
const running = (tasks: Task[]) => tasks.filter((t) => statusOf(t) === 'running');
const feedOf = (task: Task) => listEvents(task.id).map((e) => e.text);
function parkAll(tasks: Task[]) { for (const t of tasks) if (statusOf(t) === 'ready') setTask(t.id, { status: 'backlog' }); }

test('five projects with three slots start no more than the machine limit', () => {
  setSetting('machine_slots', '4');
  const tasks = [1, 2, 3, 4, 5].flatMap((n) => { const p = projectWith(`Busy ${n}`, 3); return [queue(p.id, `a${n}`), queue(p.id, `b${n}`), queue(p.id, `c${n}`)]; });
  tick();
  expect(running(tasks).length).toBe(4);
  const waiting = tasks.filter((t) => statusOf(t) === 'ready');
  expect(waiting.every((t) => getTask(t.id)?.activity === m().waitsForMachine)).toBe(true);
  expect(feedOf(waiting[0] ?? tasks[0] as Task)).toContain(m().waitsForMachineLine(4));
  parkAll(tasks);
});

test('places go by task importance across projects, not by project order', () => {
  setSetting('machine_slots', '2');
  const first = projectWith('First in the list', 3);
  const second = projectWith('Second in the list', 3);
  const low = [queue(first.id, 'low one', 'low'), queue(first.id, 'low two', 'low')];
  const urgent = [queue(second.id, 'urgent one', 'urgent'), queue(second.id, 'urgent two', 'urgent')];
  tick();
  expect(running(urgent).length).toBe(2);
  expect(running(low).length).toBe(0);
  parkAll([...low, ...urgent]);
});

test('below the memory floor no agent starts and the feed says why once', async () => {
  setSetting('memory_floor_mb', '1024');
  free = SCARCE;
  await sampleMemory();
  const p = projectWith('Short of memory', 3);
  const task = queue(p.id, 'needs memory');
  tick();
  tick();
  expect(statusOf(task)).toBe('ready');
  expect(getTask(task.id)?.activity).toBe(m().waitsForMemory);
  expect(feedOf(task).filter((text) => text === m().waitsForMemoryLine(SCARCE, GIB)).length).toBe(1);
  parkAll([task]);
});

test('with the floor left empty a step that loads no model starts on a loaded machine with room for it', async () => {
  free = 3.1 * GIB;
  await sampleMemory();
  const p = projectWith('Loaded machine', 3);
  const task = queue(p.id, 'an agent on a model served elsewhere');
  tick();
  expect(statusOf(task)).not.toBe('ready');
  expect(feedOf(task).some((text) => text.startsWith(m().waitsForMemory))).toBe(false);
});

test('with the floor left empty nothing starts once the free memory no longer holds one more agent and the reserve', async () => {
  free = 1.5 * GIB;
  await sampleMemory();
  const p = projectWith('Nearly full machine', 3);
  const task = queue(p.id, 'waits');
  tick();
  expect(statusOf(task)).toBe('ready');
  expect(feedOf(task)).toContain(m().waitsForMemoryLine(1.5 * GIB, 2 * GIB));
  parkAll([task]);
});

test('unknown memory starts one task at a time', async () => {
  failing = true;
  await sampleMemory();
  const p = projectWith('Blind', 3);
  const tasks = [queue(p.id, 'one'), queue(p.id, 'two'), queue(p.id, 'three')];
  tick();
  expect(running(tasks).length).toBe(1);
  expect(tasks.some((t) => feedOf(t).includes(m().memoryUnknown))).toBe(true);
  parkAll(tasks);
});

test('a task waiting for memory starts when the next sample is above the floor', async () => {
  setSetting('memory_floor_mb', '1024');
  free = SCARCE;
  await sampleMemory();
  const p = projectWith('Memory comes back', 3);
  const task = queue(p.id, 'waits then starts');
  tick();
  expect(statusOf(task)).toBe('ready');
  free = PLENTY;
  await sampleMemory();
  tick();
  expect(statusOf(task)).not.toBe('ready');
});

test('the default machine limit follows total memory and stays within 2..8', () => {
  expect(slotsByMemory(GIB)).toBe(MACHINE_SLOTS_MIN);
  expect(slotsByMemory(5 * GIB)).toBe(5);
  expect(slotsByMemory(128 * GIB)).toBe(MACHINE_SLOTS_MAX);
});

test('person steps are never limited by the machine', async () => {
  setSetting('memory_floor_mb', '1024');
  free = SCARCE;
  await sampleMemory();
  const p = projectWith('People only', 3);
  const decide: Stage = { id: 'decide', name: 'Decide', agent_id: '', kind: STEP.human };
  const flow = createPipeline({ name: 'A person decides', stages: [decide], edges: [{ from: START, to: decide.id, on: PASS }, { from: decide.id, to: END, on: PASS }] });
  const task = createTask({ project_id: p.id, title: 'a person decides', pipeline_id: flow.id });
  setTask(task.id, { status: 'ready' });
  tick();
  expect(statusOf(task)).toBe('review');
});

test('the recheck timer runs only while a task waits for memory', async () => {
  const timers: number[] = [];
  const realSet = globalThis.setTimeout;
  globalThis.setTimeout = ((fn: () => void, ms?: number) => { timers.push(ms ?? 0); return realSet(fn, ms); }) as typeof setTimeout;
  try {
    const p = projectWith('Recheck', 3);
    const task = queue(p.id, 'plenty of memory');
    tick();
    expect(timers).not.toContain(MEMORY_RECHECK_MS);
    setSetting('memory_floor_mb', '1024');
    free = SCARCE;
    await sampleMemory();
    const waits = queue(p.id, 'short of memory');
    tick();
    expect(timers).toContain(MEMORY_RECHECK_MS);
    parkAll([task, waits]);
  } finally { globalThis.setTimeout = realSet; }
});

test('raising the machine limit starts a task that waits for a machine slot at once', async () => {
  setSetting('machine_slots', '1');
  const project = projectWith('Waits for the machine', 3);
  const tasks = [queue(project.id, 'first'), queue(project.id, 'second')];
  tick();
  expect(running(tasks).length).toBe(1);
  await run(configSet, { key: 'machine_slots', value: '2' }, { kind: 'operator' });
  expect(running(tasks).length).toBe(2);
  parkAll(tasks);
});

function checkingTask(projectId: string, title: string, kind: string = STEP.check): Task {
  const check: Stage = { id: 'check', name: 'Check', agent_id: '', kind, ...(kind === STEP.command ? { settings: { command: 'true' } } : {}) };
  const flow = createPipeline({ name: `Only a ${kind}`, stages: [check], edges: [{ from: START, to: check.id, on: PASS }, { from: check.id, to: END, on: PASS }] });
  const task = createTask({ project_id: projectId, title, pipeline_id: flow.id });
  return setTask(task.id, { status: 'ready' }) ?? task;
}

test('one check step runs at a time on the whole machine by default, across projects and kinds', () => {
  const tasks = [1, 2].flatMap((n) => { const p = projectWith(`Checks ${n}`, 3); return [checkingTask(p.id, `check ${n}`), checkingTask(p.id, `command ${n}`, STEP.command)]; });
  tick();
  expect(running(tasks).length).toBe(1);
  const waiting = tasks.filter((t) => statusOf(t) === 'ready');
  expect(waiting.every((t) => getTask(t.id)?.activity === m().waitsForMachine)).toBe(true);
  expect(feedOf(waiting[0] ?? tasks[0] as Task)).toContain(m().waitsForChecksLine(1));
  parkAll(tasks);
});

test('the machine check limit is a setting and a check does not hold back an agent', async () => {
  await run(configSet, { key: 'machine_checks', value: '2' }, { kind: 'operator' });
  const p = projectWith('Two checks', 3);
  const checks = [checkingTask(p.id, 'first'), checkingTask(p.id, 'second'), checkingTask(p.id, 'third')];
  const work = queue(p.id, 'agent work');
  tick();
  expect(running(checks).length).toBe(2);
  expect(statusOf(work)).toBe('running');
  parkAll([...checks, work]);
});

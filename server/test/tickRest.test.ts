import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NO_RUN, createAgent, createProject, createTask, getTask, setTask } from '../src/db.js';
import { tick } from '../src/flows/dispatcher.js';
import { measureMemoryWith, sampleMemory } from '../src/flows/machineSlots.js';
import { availableMemory } from '../src/platform/machine.js';
import { GIB } from '../src/platform/units.js';

const PLENTY = 64 * GIB;
const WATCH_MS = 200;
const PAST_MS = 1_000;
const RUN_TOKEN = 'held-by-a-run';
const folder = mkdtempSync(join(tmpdir(), 'duckdock-tick-'));
const realTimeout = globalThis.setTimeout;
let ticksAtOnce = 0;

beforeAll(async () => {
  measureMemoryWith(async () => PLENTY);
  await sampleMemory();
});
afterAll(() => { globalThis.setTimeout = realTimeout; measureMemoryWith(availableMemory); rmSync(folder, { recursive: true, force: true }); });

function countingTimeout(...args: Parameters<typeof setTimeout>): ReturnType<typeof setTimeout> {
  const [run, ms] = args;
  if (run === tick && (ms ?? 0) <= 0) ticksAtOnce += 1;
  return realTimeout(...args);
}

test('a task that waits in place past its wake time with no free slot does not make the dispatcher tick again at once', async () => {
  const agent = createAgent({ name: 'Waiting worker', runtime: 'claude-code' });
  const project = createProject({ name: 'One slot', repo_path: folder, base_branch: 'main', slots: 1 });
  const busy = createTask({ project_id: project.id, title: 'Holds the slot', agent_id: agent.id });
  setTask(busy.id, { status: 'running', stage_id: '$agent', run_token: RUN_TOKEN });
  const waiting = createTask({ project_id: project.id, title: 'Waits for its children', agent_id: agent.id });
  setTask(waiting.id, { status: 'running', stage_id: '$agent', run_token: NO_RUN, wake: Date.now() - PAST_MS });
  globalThis.setTimeout = Object.assign(countingTimeout, realTimeout);
  tick();
  await Bun.sleep(WATCH_MS);
  globalThis.setTimeout = realTimeout;
  expect(getTask(waiting.id)?.run_token).toBe(NO_RUN);
  expect(ticksAtOnce).toBe(0);
  setTask(waiting.id, { status: 'backlog', wake: null });
  setTask(busy.id, { status: 'backlog', run_token: NO_RUN });
});

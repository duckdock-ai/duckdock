import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { emptyOutcome, processTools } from '../src/flows/runtools.js';
import { runLaunch } from '../src/flows/confinement.js';
import { guard, isolationOf } from '../src/flows/policy.js';
import { sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';
import { processPoll, processStart } from '../src/processes/processes.js';
import { CommandError, run } from '../src/platform/command.js';
import { createProject, createTask, setTask } from '../src/db.js';
import { freePort } from '../src/platform/net.js';
import { DUCKDOCK_HOME } from '../src/platform/home.js';
import type { ToolContext } from '../src/knowledge/memory.js';
import { scratch as scratchFolder } from './kit/temp.js';
import { git } from './kit/git.js';
import { fakeClock } from './kit/clock.js';

const SANDBOX_TEST_MS = 30_000;
const WAIT_MS = 5000;
const MAX_POLLS = 12;
const SILENT_SECONDS = 60;
const WAITED_MS = 5000;
const OUTLIVES_ITS_SHELL = '(trap "" TERM; while kill -0 $$ 2>/dev/null; do sleep 0.1; done; sleep 1) & sleep 60';
const base = realpathSync(scratchFolder('processes'));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const repo = join(base, 'repo');
const scratch = join(base, 'scratch');
const outside = join(base, 'outside');
mkdirSync(repo, { recursive: true });
git(repo, 'init', '-q', '-b', 'main');
const key = 'sk-ant-' + 'api03-' + 'aB3dE5gH7jK9mN1pQ2rS4tU6vW8xY0zC'.repeat(3);
process.env.FAKE_SERVICE_TOKEN = key;
const project = createProject({ name: 'Processes', repo_path: repo, base_branch: 'main', slots: 1 });
const task = createTask({ project_id: project.id, title: 'Serve it' });
setTask(task.id, { worktree: repo });
const tool = (name: string) => { const found = processTools.find((one) => one.name === name); if (!found) throw new Error(name); return found; };
const ctxOf = (more: Partial<ToolContext> = {}): ToolContext => ({ projectId: project.id, taskId: task.id, author: 'Coder', readOnly: false, role: 'work', outcome: emptyOutcome(), ...more });
const at = { cwd: repo, readOnly: false, hosts: [] };
const plainGuard = async (name: string, input: Record<string, unknown>) => guard(at, name, input);
const local = { any: false, ports: [], never: [], sockets: [] };
const isolation = isolationOf({ worktree: repo, repo, home: join(base, 'home'), scratch, readOnly: false, user: homedir(), runtime: [], branch: null, local });

async function started(ctx: ToolContext, command: string): Promise<{ id?: string; text: string }> {
  const text = await tool('start_process').run({ name: 'probe', command }, ctx);
  const shown: unknown = JSON.parse(text.startsWith('{') ? text : '{}');
  return { text, ...(shown && typeof shown === 'object' && 'id' in shown && typeof shown.id === 'string' ? { id: shown.id } : {}) };
}
async function printed(ctx: ToolContext, id: string): Promise<string> {
  let output = '';
  for (let polls = 0; polls < MAX_POLLS; polls += 1) {
    const answer = JSON.parse(await tool('process_poll').run({ id, wait_ms: WAIT_MS }, ctx));
    output += String(answer.output ?? '');
    if (answer.state === 'ended') break;
  }
  return output;
}

test('a task agent cannot start a process through the command, only through the tool of its own run', async () => {
  const agent = { kind: 'agent', name: 'Coder', projectId: project.id, taskId: task.id } as const;
  await expect(run(processStart, { task_id: task.id, name: 'x', command: `touch ${outside}` }, agent)).rejects.toBeInstanceOf(CommandError);
  const refused = await started(ctxOf(), `touch ${outside}`);
  expect(refused.id).toBeUndefined();
  expect(existsSync(outside)).toBe(false);
});

test('the lead agent cannot start a process: it would run outside any sandbox, and the lead runs no commands', async () => {
  const lead = { kind: 'lead', projectId: project.id, mode: 'auto' } as const;
  const made = join(base, 'lead-made');
  expect(() => run(processStart, { task_id: task.id, name: 'x', command: `touch ${made}` }, lead)).toThrow(CommandError);
  expect(existsSync(made)).toBe(false);
});

test('a read-only run cannot start a process at all', async () => {
  const launch = runLaunch({ readOnly: true, guard: plainGuard, isolation: undefined, env: {}, ports: () => [], cwd: base });
  const refused = await started(ctxOf({ launch, readOnly: true, role: 'review' }), `touch ${outside}`);
  expect(refused.id).toBeUndefined();
  expect(existsSync(outside)).toBe(false);
});

test('the shell rules refuse a process the same way they refuse a shell command', async () => {
  const launch = runLaunch({ readOnly: false, guard: plainGuard, isolation: undefined, env: {}, ports: () => [], cwd: base });
  const refused = await started(ctxOf({ launch }), 'git push --force origin HEAD:main');
  expect(refused.id).toBeUndefined();
  expect(refused.text).toBe(guard(at, 'Bash', { command: 'git push --force origin HEAD:main' }).reason ?? 'refused');
});

test('a process gets the environment of an agent, and what it prints comes back with secrets hidden', async () => {
  const launch = runLaunch({ readOnly: false, guard: plainGuard, isolation: undefined, env: {}, ports: () => [], cwd: base });
  const ctx = ctxOf({ launch });
  const { id } = await started(ctx, `echo "env=$FAKE_SERVICE_TOKEN"; echo "said=${key}"`);
  expect(id).toBeDefined();
  const output = await printed(ctx, id ?? '');
  expect(output).toContain('env=\n');
  expect(output).toContain('said=');
  expect(output).not.toContain(key);
}, SANDBOX_TEST_MS);

test('the first process of a run gets the port of the run, the one its browser may open', async () => {
  const launch = runLaunch({ readOnly: false, guard: plainGuard, isolation: undefined, env: {}, ports: () => [], cwd: base });
  const ownPort = await freePort();
  const ctx = ctxOf({ launch, ownPort });
  const { id, text } = await started(ctx, 'echo "port=$PORT"');
  expect(JSON.parse(text).offered_port).toBe(ownPort);
  expect(await printed(ctx, id ?? '')).toContain(`port=${ownPort}`);
}, SANDBOX_TEST_MS);

describe.skipIf(!sandboxReady())('in an isolated project', () => {
  test.skipIf(!Bun.which('node'))('node starts in a sandboxed process although its output file lives in the closed data folder', async () => {
    const closed = isolationOf({ worktree: repo, repo, home: DUCKDOCK_HOME, scratch, readOnly: false, user: homedir(), runtime: [], branch: null, local });
    const launch = runLaunch({ readOnly: false, guard: plainGuard, isolation: closed, env: { DUCKDOCK_HOME: scratch }, ports: () => [], cwd: base });
    const ctx = ctxOf({ launch });
    const { id } = await started(ctx, 'node -p "40 + 2"');
    expect(await printed(ctx, id ?? '')).toContain('42');
  }, SANDBOX_TEST_MS);

  test('a process runs in the same sandbox as the shell', async () => {
    const launch = runLaunch({ readOnly: false, guard: plainGuard, isolation, env: { DUCKDOCK_HOME: scratch }, ports: () => [], cwd: base });
    const ctx = ctxOf({ launch });
    const { id } = await started(ctx, `touch ${outside}; echo inside > made.txt; echo done`);
    expect(id).toBeDefined();
    expect(await printed(ctx, id ?? '')).toContain('done');
    expect(existsSync(outside)).toBe(false);
    expect(readFileSync(join(repo, 'made.txt'), 'utf8')).toBe('inside\n');
  }, SANDBOX_TEST_MS);
});

test('anyone else reading the output sees it hidden too', async () => {
  const launch = runLaunch({ readOnly: false, guard: plainGuard, isolation: undefined, env: {}, ports: () => [], cwd: base });
  const { id } = await started(ctxOf({ launch }), `echo "${key}"`);
  const answer = await run(processPoll, { id: id ?? '', wait_ms: WAIT_MS }, { kind: 'operator' });
  expect(answer.output).not.toContain(key);
});

test('polling a silent process still running says how long it has run, so a patient wait is not the same answer each time', async () => {
  const launch = runLaunch({ readOnly: false, guard: plainGuard, isolation: undefined, env: {}, ports: () => [], cwd: base });
  const ctx = ctxOf({ launch });
  const { id } = await started(ctx, `sleep ${SILENT_SECONDS}`);
  const poll = async () => JSON.parse(await tool('process_poll').run({ id, wait_ms: 0 }, ctx));
  const clock = fakeClock();
  try {
    const first = await poll();
    clock.advance(WAITED_MS);
    const later = await poll();
    expect(later.state).toBe('running');
    expect(later.running_seconds - first.running_seconds).toBeGreaterThanOrEqual(WAITED_MS / 1000);
  } finally {
    clock.restore();
    await tool('stop_process').run({ id }, ctx);
    await printed(ctx, id ?? '');
  }
}, SANDBOX_TEST_MS);

test('a stopped process is over once its whole group has ended, though what it started outlives the shell that led it', async () => {
  const ctx = ctxOf({ launch: runLaunch({ readOnly: false, guard: plainGuard, isolation: undefined, env: {}, ports: () => [], cwd: base }) });
  const { id } = await started(ctx, OUTLIVES_ITS_SHELL);
  await tool('stop_process').run({ id }, ctx);
  const answer = JSON.parse(await tool('process_poll').run({ id, wait_ms: WAIT_MS }, ctx));
  expect(answer.state).toBe('ended');
}, SANDBOX_TEST_MS);

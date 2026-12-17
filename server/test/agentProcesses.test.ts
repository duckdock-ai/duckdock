import { afterAll, describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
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
import type { ToolContext } from '../src/knowledge/memory.js';

const SANDBOX_TEST_MS = 90_000;
const WAIT_MS = 5000;
const MAX_POLLS = 12;
const base = realpathSync(mkdtempSync(join(tmpdir(), 'duckdock-processes-')));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const repo = join(base, 'repo');
const scratch = join(base, 'scratch');
const outside = join(base, 'outside');
mkdirSync(repo, { recursive: true });
execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repo });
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
  const launch = runLaunch({ readOnly: true, guard: plainGuard, isolation: undefined, env: {}, ports: () => [], cwd: tmpdir() });
  const refused = await started(ctxOf({ launch, readOnly: true, role: 'review' }), `touch ${outside}`);
  expect(refused.id).toBeUndefined();
  expect(existsSync(outside)).toBe(false);
});

test('the shell rules refuse a process the same way they refuse a shell command', async () => {
  const launch = runLaunch({ readOnly: false, guard: plainGuard, isolation: undefined, env: {}, ports: () => [], cwd: tmpdir() });
  const refused = await started(ctxOf({ launch }), 'git push --force origin HEAD:main');
  expect(refused.id).toBeUndefined();
  expect(refused.text).toBe(guard(at, 'Bash', { command: 'git push --force origin HEAD:main' }).reason ?? 'refused');
});

test('a process gets the environment of an agent, and what it prints comes back with secrets hidden', async () => {
  const launch = runLaunch({ readOnly: false, guard: plainGuard, isolation: undefined, env: {}, ports: () => [], cwd: tmpdir() });
  const ctx = ctxOf({ launch });
  const { id } = await started(ctx, `echo "env=$FAKE_SERVICE_TOKEN"; echo "said=${key}"`);
  expect(id).toBeDefined();
  const output = await printed(ctx, id ?? '');
  expect(output).toContain('env=\n');
  expect(output).toContain('said=');
  expect(output).not.toContain(key);
}, SANDBOX_TEST_MS);

test('the first process of a run gets the port of the run, the one its browser may open', async () => {
  const launch = runLaunch({ readOnly: false, guard: plainGuard, isolation: undefined, env: {}, ports: () => [], cwd: tmpdir() });
  const ownPort = await freePort();
  const ctx = ctxOf({ launch, ownPort });
  const { id, text } = await started(ctx, 'echo "port=$PORT"');
  expect(JSON.parse(text).port).toBe(ownPort);
  expect(await printed(ctx, id ?? '')).toContain(`port=${ownPort}`);
}, SANDBOX_TEST_MS);

describe.skipIf(!sandboxReady())('in an isolated project', () => {
  test('a process runs in the same sandbox as the shell', async () => {
    const launch = runLaunch({ readOnly: false, guard: plainGuard, isolation, env: { DUCKDOCK_HOME: scratch }, ports: () => [], cwd: tmpdir() });
    const ctx = ctxOf({ launch });
    const { id } = await started(ctx, `touch ${outside}; echo inside > made.txt; echo done`);
    expect(id).toBeDefined();
    expect(await printed(ctx, id ?? '')).toContain('done');
    expect(existsSync(outside)).toBe(false);
    expect(readFileSync(join(repo, 'made.txt'), 'utf8')).toBe('inside\n');
  }, SANDBOX_TEST_MS);
});

test('anyone else reading the output sees it hidden too', async () => {
  const launch = runLaunch({ readOnly: false, guard: plainGuard, isolation: undefined, env: {}, ports: () => [], cwd: tmpdir() });
  const { id } = await started(ctxOf({ launch }), `echo "${key}"`);
  await Bun.sleep(WAIT_MS / 5);
  const answer = await run(processPoll, { id: id ?? '', wait_ms: 0 }, { kind: 'operator' });
  expect(answer.output).not.toContain(key);
});

import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { runSpend } from '../src/agents/runSpend.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { guardOf, hostsFor, isolationFor, mayGuardInsteadOfSandbox, needsOf, runIsolated } from '../src/flows/agentLimits.js';
import { AskedFirst, guardInsteadOfSandbox, UNSANDBOXED_ASK } from '../src/flows/unsandboxed.js';
import { PlaceRefused } from '../src/flows/policy.js';
import { readOnlyCommand } from '../src/flows/catalogue.js';
import { askAnswer } from '../src/flows/permissionCommands.js';
import type { AgentRun } from '../src/flows/agentRun.js';
import { claudeCode } from '../src/agents/adapters/claude.js';
import { codex } from '../src/agents/adapters/codex.js';
import { duckdock } from '../src/agents/adapters/duckdock/runtime.js';
import { sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';
import { placeRefusal } from '../src/places/places.js';
import { LOCAL_PLACE } from '../src/db/schema/places.js';
import { projectUpdate } from '../src/projects/projectCommands.js';
import { run, CommandError } from '../src/platform/command.js';
import { m } from '../src/platform/i18n.js';
import { STARTED_ORIGIN } from '../src/shapes/autonomy.shared.js';
import { createPermissionRule, createProject, createTask, getProject, getTask, openAsksOfTask, revokePermissionRule, setTask, updateProject, type Stage, type Task } from '../src/db.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-unsandboxed-'));
const scratch = mkdtempSync(join(tmpdir(), 'duckdock-unsandboxed-scratch-'));
afterAll(() => { rmSync(copy, { recursive: true, force: true }); rmSync(scratch, { recursive: true, force: true }); });
const operator = { kind: 'operator' } as const;
const project = createProject({ name: 'Windows box', repo_path: copy, base_branch: 'main', slots: 1 });
updateProject(project.id, { isolation: 'off' });
const review: Stage = { id: 'r', name: 'Review', agent_id: '', kind: 'review' };
const LOCAL = { id: LOCAL_PLACE, name: 'This machine', kind: LOCAL_PLACE, settings: '{}' };
const WRITE_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'apply_patch'];
const WRITING_COMMANDS = [
  'echo x > notes.md', 'cat a >> b', 'rm README.md', 'git commit -m done', 'git checkout -- .', "sed -i 's/a/b/' README.md", 'find . -delete', 'touch new',
  'tee out.txt', 'echo hi | tee out.txt', 'cp a b', 'mv a b', 'bash -c "rm README.md"', 'python -c "open(\'x\',\'w\')"', 'cat $(rm README.md)', 'ls; rm README.md',
  'ls && rm README.md', 'git diff --output=patch.txt', 'rg --pre=sh foo', 'git -c core.pager=sh log', 'git grep -O sh foo', 'sort -o out.txt in.txt', 'uniq in out',
  'tree -o out.txt', 'npm install', 'curl -o x https://example.com',
];
const READING_COMMANDS = ['git log --oneline', 'git diff HEAD~1 | head -20', 'rg -n token src', 'ls -la', 'cat README.md', 'find . -name "*.ts"', 'git show HEAD:package.json'];
const OUTSIDE_READS = ['cat /etc/passwd', 'cat ~/.ssh/id_rsa', 'rg secret ../other-project', 'ls C:\\Users'];

function taskOf(origin = ''): Task {
  const task = createTask({ project_id: project.id, title: 'Read the code' });
  if (origin) setTask(task.id, { origin });
  return getTask(task.id) ?? task;
}
const work: Stage = { id: 'w', name: 'Work', agent_id: '', kind: 'work' };
function runOf(task: Task, guardOnly = true, writes = false): AgentRun {
  const at = { project: getProject(project.id) ?? project, pipeline: { id: 'p', name: 'p', max_loops: 1 } as never, stage: writes ? work : review, runId: null, token: '' };
  return { task, at, type: { readOnly: !writes } as never, state: { abort: new AbortController(), runId: 'r1', detached: false, timedOut: false }, pulse: null, spend: runSpend(''), ok: true, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: copy, closeBridge: () => undefined, calls: new Map(), called: 0, guardOnly };
}
const closed = isolationFor(runOf(taskOf()), scratch, []).isolation;
const guardFor = (agentRun: AgentRun) => guardOf(agentRun, closed);

test('a read-only run without a system sandbox refuses every tool that writes a file', async () => {
  const guard = guardFor(runOf(taskOf()));
  for (const tool of WRITE_TOOLS) {
    const verdict = await guard(tool, { file_path: join(copy, 'README.md'), content: 'x', old_string: 'a', new_string: 'b', input: '*** Begin Patch\n*** Add File: x\n+y\n*** End Patch' }, true);
    expect({ tool, allow: verdict.allow }).toEqual({ tool, allow: false });
  }
});

test('the shell of a guard-only run never runs a writing command on its own: each becomes a question', async () => {
  for (const command of WRITING_COMMANDS) {
    const task = taskOf();
    const verdict = await guardFor(runOf(task))('Bash', { command }, true);
    expect({ command, allow: verdict.allow }).toEqual({ command, allow: false });
    expect({ command, asked: openAsksOfTask(task.id).map((ask) => ask.kind) }).toEqual({ command, asked: ['command'] });
  }
});

test('the shell of a guard-only run reads inside the project without asking, and asks before reading outside it', async () => {
  for (const command of READING_COMMANDS) {
    const task = taskOf();
    expect({ command, allow: (await guardFor(runOf(task))('Bash', { command }, true)).allow }).toEqual({ command, allow: true });
    expect(openAsksOfTask(task.id)).toEqual([]);
  }
  for (const command of OUTSIDE_READS) {
    const task = taskOf();
    expect({ command, allow: (await guardFor(runOf(task))('Bash', { command }, true)).allow }).toEqual({ command, allow: false });
    expect(openAsksOfTask(task.id).map((ask) => ask.subject)).toEqual([command]);
  }
});

test('the shared read-only list keeps out the flags that write files or run programs', () => {
  for (const command of ['git diff --output=f', 'rg --pre=sh foo', 'git -c core.pager=sh log', 'git grep -O sh foo', 'tree -o f', 'uniq a b', 'file -C x', 'date -s 1']) expect({ command, reads: readOnlyCommand(command) }).toEqual({ command, reads: false });
  for (const command of ['git log -p', 'sort x | uniq -c', 'rg -n foo', 'tree src']) expect({ command, reads: readOnlyCommand(command) }).toEqual({ command, reads: true });
});

test('a guard-only run reaches only the project hosts: a new address and a search become questions', async () => {
  updateProject(project.id, { hosts: JSON.stringify(['docs.example.com']) });
  const task = taskOf();
  const agentRun = runOf(task);
  expect(hostsFor(agentRun)).toEqual(['docs.example.com']);
  const guard = guardFor(agentRun);
  expect((await guard('WebFetch', { url: 'https://docs.example.com/api' }, true)).allow).toBe(true);
  expect((await guard('WebFetch', { url: 'https://other.example.org/' }, true)).allow).toBe(false);
  expect((await guard('mcp__playwright__browser_navigate', { url: 'https://elsewhere.example.net/' }, true)).allow).toBe(false);
  expect(openAsksOfTask(task.id).map((ask) => [ask.kind, ask.subject]).sort()).toEqual([['page', 'elsewhere.example.net'], ['page', 'other.example.org']]);
  expect((await guardFor(runOf(taskOf()))('WebSearch', { query: 'sqlite wal' }, true)).allow).toBe(false);
  updateProject(project.id, { hosts: '[]' });
});

const allowRule = (kind: string, pattern: string) => createPermissionRule({ kind, pattern, match: '', effect: 'allow', place: 'any', scope: 'project', scope_id: project.id, origin: 'set', template: '', category: '', risk: '', remember: 1, once: 0, note: '', by: 'test', ask_id: null });

test('web reads of a guard-only run follow the project rules: what a rule allows runs without a question', async () => {
  const host = allowRule('host', 'reference.example.org');
  const search = allowRule('search', 'any');
  const task = taskOf();
  const guard = guardFor(runOf(task));
  expect(hostsFor(runOf(task))).toContain('reference.example.org');
  expect((await guard('WebFetch', { url: 'https://reference.example.org/guide' }, true)).allow).toBe(true);
  expect((await guard('mcp__playwright__browser_navigate', { url: 'https://reference.example.org/' }, true)).allow).toBe(true);
  expect((await guard('WebSearch', { query: 'sqlite wal' }, true)).allow).toBe(true);
  expect(openAsksOfTask(task.id)).toEqual([]);
  revokePermissionRule(host.id, 'test');
  revokePermissionRule(search.id, 'test');
  const later = taskOf();
  expect((await guardFor(runOf(later))('WebSearch', { query: 'sqlite wal' }, true)).allow).toBe(false);
  expect(openAsksOfTask(later.id).map((ask) => ask.kind)).toEqual(['search']);
});

test('a guard-only run reads no hidden place of the home folder with the file tools', async () => {
  const verdict = await guardFor(runOf(taskOf()))('Read', { file_path: join(homedir(), '.ssh', 'id_rsa') }, true);
  expect(verdict.allow).toBe(false);
});

test('an unattended task gets a refusal with the reason instead of a question', async () => {
  for (const origin of [STARTED_ORIGIN]) {
    const task = taskOf(origin);
    const verdict = await guardFor(runOf(task))('Bash', { command: 'rm README.md' }, true);
    expect(verdict.allow).toBe(false);
    expect(verdict.reason).toBe(m().unattendedRefused('rm README.md'));
    const host = await guardFor(runOf(task))('WebFetch', { url: 'https://other.example.org/' }, true);
    expect(host.allow).toBe(false);
    expect(openAsksOfTask(task.id)).toEqual([]);
  }
  const autonomous = taskOf();
  setTask(autonomous.id, { autonomy: 'autonomous' });
  const refused = await guardFor(runOf(getTask(autonomous.id) ?? autonomous))('Bash', { command: 'git commit -m x' }, true);
  expect(refused.allow).toBe(false);
  expect(openAsksOfTask(autonomous.id)).toEqual([]);
});

test('without the setting the person is asked once; allowing for the project stores the setting through a command', async () => {
  updateProject(project.id, { unsandboxed: 'off' });
  const task = taskOf();
  const first = runOf(task, false);
  expect(() => guardInsteadOfSandbox(first, duckdock, true)).toThrow(AskedFirst);
  const [ask] = openAsksOfTask(task.id);
  expect(ask?.kind).toBe(UNSANDBOXED_ASK);
  expect(ask?.subject).toBe(m().unsandboxedAsk);
  expect(ask?.risk).toContain('DuckDock checks every action itself');
  expect(first.outcome.asks).toEqual([ask?.id ?? '']);
  setTask(task.id, { status: 'review' });
  await run(askAnswer, { id: ask?.id ?? '', choice: 'project' }, operator);
  expect(getProject(project.id)?.unsandboxed).toBe('on');
  const again = runOf(getTask(task.id) ?? task, false);
  guardInsteadOfSandbox(again, claudeCode, true);
  expect(again.guardOnly).toBe(true);
  expect(runIsolated(again)).toBe(false);
  expect(needsOf(again)).not.toContain('readOnly');
  expect(needsOf(again)).not.toContain('isolation');
});

test('codex is refused when the step would run without a sandbox', () => {
  updateProject(project.id, { unsandboxed: 'on' });
  expect(() => guardInsteadOfSandbox(runOf(taskOf(), false), codex, true)).toThrow(PlaceRefused);
});

test('an unattended task asks to run without a sandbox and waits for the answer instead of failing', () => {
  updateProject(project.id, { unsandboxed: 'off' });
  const task = taskOf(STARTED_ORIGIN);
  expect(() => guardInsteadOfSandbox(runOf(task, false), duckdock, true)).toThrow(AskedFirst);
  expect(openAsksOfTask(task.id).map((ask) => ask.kind)).toEqual([UNSANDBOXED_ASK]);
});

test('a step that changes files in an isolated project runs guarded once the project allows it, and the permissions decide its commands', async () => {
  updateProject(project.id, { isolation: 'on', unsandboxed: 'off' });
  const task = taskOf();
  const writing = runOf(task, false, true);
  expect(mayGuardInsteadOfSandbox(writing)).toBe(true);
  expect(() => guardInsteadOfSandbox(writing, duckdock, false)).toThrow(AskedFirst);
  const [ask] = openAsksOfTask(task.id);
  setTask(task.id, { status: 'review' });
  await run(askAnswer, { id: ask?.id ?? '', choice: 'project' }, operator);
  const allowed = runOf(getTask(task.id) ?? task, false, true);
  guardInsteadOfSandbox(allowed, duckdock, false);
  expect(allowed.guardOnly).toBe(true);
  expect(needsOf(allowed)).not.toContain('isolation');
  expect(needsOf(allowed)).not.toContain('hosts');
  const guard = guardFor(allowed);
  expect((await guard('Write', { file_path: join(copy, 'NOTES.md'), content: 'x' }, true)).allow).toBe(true);
  expect((await guard('Bash', { command: 'git commit -m done' }, true)).allow).toBe(true);
  expect((await guard('Bash', { command: 'git push --force' }, true)).allow).toBe(false);
  expect((await guard('WebFetch', { url: 'https://other.example.org/' }, true)).allow).toBe(false);
  updateProject(project.id, { isolation: 'off' });
});

test('a step that changes files in a project with isolation off needs no sandbox and is never asked about one', () => {
  updateProject(project.id, { isolation: 'off', unsandboxed: 'off' });
  expect(mayGuardInsteadOfSandbox(runOf(taskOf(), false, true))).toBe(false);
});

test('only a person turns the setting on', () => {
  for (const actor of [{ kind: 'lead', projectId: project.id } as const, { kind: 'agent', name: 'a', projectId: project.id, taskId: null } as const]) {
    expect(() => run(projectUpdate, { id: project.id, unsandboxed: 'on' }, actor)).toThrow(CommandError);
  }
});

test('where a system sandbox exists the read-only run keeps it', () => {
  const plain = runOf(taskOf(), false);
  expect(mayGuardInsteadOfSandbox(plain)).toBe(true);
  expect(placeRefusal(LOCAL, ['isolation']) === null).toBe(sandboxReady());
  expect(runIsolated(plain)).toBe(true);
  expect(needsOf(plain)).toEqual(expect.arrayContaining(['readOnly', 'isolation']));
  expect(isolationFor(plain, scratch, []).isolation?.denyWrite).toContain(copy);
});

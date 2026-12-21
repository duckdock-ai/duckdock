import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { runSpend } from '../src/agents/runSpend.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { guardOf, hostsFor, isolationFor, mayGuardInsteadOfSandbox, needsOf, runIsolated } from '../src/flows/agentLimits.js';
import { guardInsteadOfSandbox } from '../src/flows/unsandboxed.js';
import { PlaceRefused } from '../src/flows/policy.js';
import { readOnlyCommand } from '../src/flows/catalogue.js';
import { applyTemplate } from '../src/flows/permissionTemplates.js';
import type { AgentRun } from '../src/flows/agentRun.js';
import { claudeCode } from '../src/agents/adapters/claude.js';
import { codex } from '../src/agents/adapters/codex.js';
import { duckdock } from '../src/agents/adapters/duckdock/runtime.js';
import { sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';
import { placeRefusal } from '../src/places/places.js';
import { LOCAL_PLACE } from '../src/db/schema/places.js';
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
const READING_COMMANDS = [
  'git log --oneline', 'git diff HEAD~1 | head -20', 'rg -n token src', 'ls -la', 'cat README.md', 'find . -name "*.ts"', 'git show HEAD:package.json',
  'cd src && ls', 'cat {README,NOTES}.md', "rg -n 'TODO$' src",
];
const RUNS_A_PROGRAM = [
  'sort --compress-program=sh notes.txt', 'sort --compress-program sh notes.txt', 'sort -o/tmp/sorted notes.txt', 'sort -uo sorted notes.txt', 'sort -T /tmp notes.txt',
  'find . -exec sh {} \\;', 'find . -execdir sh {} \\;', 'find . -ok rm {} \\;', 'find . -okdir rm {} \\;', 'find . -delete', 'find . -fprint list.txt', 'find . -fls list.txt',
  'git -c core.pager=sh log', 'git -ccore.pager=sh log', 'git --config-env=core.pager=PAGER_CMD log', 'git -p log', 'git --paginate log', 'git --exec-path=/tmp status',
  'git diff --ext-diff', 'git log -p --textconv', 'git cat-file --filters HEAD:README.md', 'git show --output=out.patch', 'git grep --open-files-in-pager=sh foo',
  'GIT_EXTERNAL_DIFF=sh git diff', 'GIT_PAGER=sh git log', 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.pager GIT_CONFIG_VALUE_0=sh git log', 'env GIT_EXTERNAL_DIFF=sh git diff',
  'LESSOPEN="|sh x" cat README.md', 'echo $(GIT_PAGER=sh git log)', 'bash -c "GIT_EXTERNAL_DIFF=sh git diff"',
  'less README.md', 'more README.md', 'rg -z foo', 'rg --search-zip foo', 'rg --hostname-bin=sh foo', 'rg --pre sh foo', 'tree -o/tmp/tree.txt',
  'tar --to-command=sh -xf a.tar', 'tar --use-compress-program=sh -tf a.tar', 'rsync -e sh a b', 'xargs rm', 'man -P sh ls', "awk 'BEGIN{system(\"sh\")}'",
  'sed -i s/a/b/ README.md', 'sed -n w/tmp/x README.md', 'sed e README.md', 'env sh', 'nice sh', 'timeout 5 sh', 'time sh', 'time -o out ls', 'curl -o x https://example.com',
];
const PLAIN_READS = ['LANG=C ls', 'TZ=UTC date', 'env LC_ALL=C sort notes.txt', 'git log -p', 'git -P log', 'git --no-pager log', 'timeout 5 rg foo', 'nice ls', 'time ls', 'sort -k2 -n notes.txt', 'jq . package.json'];
const OUTSIDE_READS = [
  'cat /etc/passwd', 'cat ~/.ssh/id_rsa', 'rg secret ../other-project', 'ls C:\\Users',
  'cat $HOME/.ssh/id_rsa', 'cd; cat .aws/credentials', 'cat {/etc/passwd,x}', 'cat "${HOME}/.netrc"',
  'cd; cat notes.txt', 'cd - && cat notes.txt', 'cat $NOTES_DIR/plan.md', 'ls ~root', 'CDPATH=/ cd etc; cat passwd',
];

function taskOf(origin = '', projectId = project.id): Task {
  const task = createTask({ project_id: projectId, title: 'Read the code' });
  if (origin) setTask(task.id, { origin });
  return getTask(task.id) ?? task;
}
const work: Stage = { id: 'w', name: 'Work', agent_id: '', kind: 'work' };
function runOf(task: Task, guardOnly = true, writes = false): AgentRun {
  const at = { project: getProject(task.project_id) ?? project, pipeline: { id: 'p', name: 'p', max_loops: 1 } as never, stage: writes ? work : review, runId: null, token: '' };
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

test('a read that runs a program or writes a file asks in a guard-only run, and plain reads with safe settings and wrappers do not', async () => {
  for (const command of RUNS_A_PROGRAM) {
    const task = taskOf();
    expect({ command, allow: (await guardFor(runOf(task))('Bash', { command }, true)).allow }).toEqual({ command, allow: false });
    expect({ command, asked: openAsksOfTask(task.id).map((ask) => ask.kind) }).toEqual({ command, asked: ['command'] });
  }
  for (const command of PLAIN_READS) {
    const task = taskOf();
    expect({ command, allow: (await guardFor(runOf(task))('Bash', { command }, true)).allow }).toEqual({ command, allow: true });
    expect(openAsksOfTask(task.id)).toEqual([]);
  }
});

const asking = createProject({ name: 'Asks first', repo_path: copy, base_branch: 'main', slots: 1 });
updateProject(asking.id, { isolation: 'off' });

test('the Ask preset lets the same plain reads through and asks about every read that runs a program or writes a file', async () => {
  applyTemplate(asking.id, 'ask', 'test');
  const verdict = async (command: string) => ({ command, allow: (await guardFor(runOf(taskOf('', asking.id), false, true))('Bash', { command }, true)).allow });
  for (const command of RUNS_A_PROGRAM) expect(await verdict(command)).toEqual({ command, allow: false });
  for (const command of [...PLAIN_READS, ...READING_COMMANDS]) expect(await verdict(command)).toEqual({ command, allow: true });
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

test('without a system sandbox a step that only reads runs guarded at once: no question, the read-only rule holds', () => {
  const task = taskOf();
  const reading = runOf(task, false);
  guardInsteadOfSandbox(reading, claudeCode, true);
  expect(openAsksOfTask(task.id)).toEqual([]);
  expect(reading.guardOnly).toBe(true);
  expect(runIsolated(reading)).toBe(false);
  expect(needsOf(reading)).not.toContain('readOnly');
  expect(needsOf(reading)).not.toContain('isolation');
});

test('codex is refused when the step would run without a sandbox', () => {
  expect(() => guardInsteadOfSandbox(runOf(taskOf(), false), codex, true)).toThrow(PlaceRefused);
});

test('an unattended task runs without a sandbox too: nothing waits for a person', () => {
  const task = taskOf(STARTED_ORIGIN);
  const unwatched = runOf(task, false);
  guardInsteadOfSandbox(unwatched, duckdock, true);
  expect(unwatched.guardOnly).toBe(true);
  expect(openAsksOfTask(task.id)).toEqual([]);
});

test('a step that changes files in an isolated project runs guarded with no question, and the permissions decide its commands', async () => {
  updateProject(project.id, { isolation: 'on' });
  const task = taskOf();
  const writing = runOf(task, false, true);
  expect(mayGuardInsteadOfSandbox(writing)).toBe(true);
  guardInsteadOfSandbox(writing, duckdock, false);
  expect(openAsksOfTask(task.id)).toEqual([]);
  expect(writing.guardOnly).toBe(true);
  expect(needsOf(writing)).not.toContain('isolation');
  expect(needsOf(writing)).not.toContain('hosts');
  const guard = guardFor(writing);
  expect((await guard('Write', { file_path: join(copy, 'NOTES.md'), content: 'x' }, true)).allow).toBe(true);
  expect((await guard('Bash', { command: 'git commit -m done' }, true)).allow).toBe(true);
  expect((await guard('Bash', { command: 'git push --force' }, true)).allow).toBe(false);
  updateProject(project.id, { isolation: 'off' });
});

test('a step that changes files in a project with isolation off needs no sandbox', () => {
  updateProject(project.id, { isolation: 'off' });
  expect(mayGuardInsteadOfSandbox(runOf(taskOf(), false, true))).toBe(false);
});

test('where a system sandbox exists the read-only run keeps it', () => {
  const plain = runOf(taskOf(), false);
  expect(mayGuardInsteadOfSandbox(plain)).toBe(true);
  expect(placeRefusal(LOCAL, ['isolation']) === null).toBe(sandboxReady());
  expect(runIsolated(plain)).toBe(true);
  expect(needsOf(plain)).toEqual(expect.arrayContaining(['readOnly', 'isolation']));
  expect(isolationFor(plain, scratch, []).isolation?.denyWrite).toContain(copy);
});

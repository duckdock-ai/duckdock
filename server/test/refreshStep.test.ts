import { afterAll, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seal } from '../src/agents/connections.js';
import { existsSync } from 'node:fs';
import { createProject, createServiceConnection, createTask, deleteServiceConnection, listEvents, openedByStep, pullsOfTask, setServiceConnection, setTask, type Stage, type Task } from '../src/db.js';
import { baseConflict } from '../src/hosting/watch.js';
import type { PullRead } from '../src/hosting/github.js';
import { limitsOf } from '../src/hosting/watchLimits.js';
import { freshGate, refreshStep } from '../src/hosting/refreshStep.js';
import { evidenceValue } from '../src/flows/evidence.js';
import { getLanguage, m, setLanguage } from '../src/platform/i18n.js';
import { github } from '../src/services/catalog/github.js';
import { addService } from '../src/services/serviceRegistry.js';
import { RESULT, type StepResult } from '../src/shapes/stepResult.shared.js';
import { git } from './instance.js';

const SERVICE = 'test.refresh';
const SITE = 'https://refresh.test';
const REPO = 'duck/pond';
const BASE = 'main';
const BRANCH = 'swim';
const NUMBER = 9;
const TEST_WITHIN_MS = 30_000;
const before = getLanguage();
setLanguage('en');

const conclusions = new Map<string, string>();
const headOf = (where: string, ref: string) => git(where, 'rev-parse', ref);
const origin = mkdtempSync(join(tmpdir(), 'duckdock-refresh-origin-'));
git(origin, 'init', '-q', '--bare', '-b', BASE);
const server = Bun.serve({
  port: 0, hostname: '127.0.0.1',
  fetch: (request) => {
    const path = new URL(request.url).pathname;
    if (path.endsWith(`/rules/branches/${BASE}`)) return Response.json([]);
    if (path.endsWith(`/branches/${BASE}`)) return Response.json({ name: BASE, protected: false });
    const runs = /\/commits\/([0-9a-f]+)\/check-runs$/.exec(path);
    if (runs) {
      const conclusion = conclusions.get(runs[1] ?? '');
      const list = conclusion ? [{ id: 1, name: 'test', status: 'completed', conclusion, details_url: `${SITE}/${REPO}/runs/1`, app: { slug: 'github-actions', id: 1 }, output: { title: null, summary: null } }] : [];
      return Response.json({ total_count: list.length, check_runs: list });
    }
    if (path.endsWith('/status')) return Response.json({ state: 'pending', total_count: 0, statuses: [] });
    if (path.endsWith(`/pulls/${NUMBER}`)) return Response.json({ number: NUMBER, title: 'Swim', html_url: `${SITE}/${REPO}/pull/${NUMBER}`, state: 'open', merged_at: null, user: { login: 'duck' }, created_at: '', updated_at: '', head: { ref: BRANCH, sha: headOf(origin, BRANCH), repo: null }, base: { ref: BASE } });
    return new Response('{}', { status: 404 });
  },
});
const address = `http://127.0.0.1:${server.port}`;
const removeService = addService({ ...github, id: SERVICE, base: address, fields: [...github.fields, { key: 'site', fallback: SITE }], test: { ...github.test, url: `${address}/user` } });
const connectionId = createServiceConnection({ service: SERVICE, name: 'Refresh hub', fields: seal(JSON.stringify({ token: 'made-up-token', site: SITE })), person_id: '' });
setServiceConnection(connectionId, { ok: 1, checked: Date.now() });

const folders: string[] = [origin];
const commit = (where: string, file: string, text: string) => {
  writeFileSync(join(where, file), text);
  git(where, 'add', '-A');
  git(where, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', file);
  return headOf(where, 'HEAD');
};
const clone = () => {
  const folder = mkdtempSync(join(tmpdir(), 'duckdock-refresh-work-'));
  folders.push(folder);
  git(folder, 'clone', '-q', origin, '.');
  git(folder, 'config', `url.${origin}.insteadOf`, `${SITE}/${REPO}.git`);
  return folder;
};
const seed = clone();
commit(seed, 'README.md', 'pond\n');
git(seed, 'push', '-q', 'origin', BASE);
const project = createProject({ name: 'Refresh', repo_path: seed, base_branch: BASE, slots: 1 });
afterAll(() => { setLanguage(before); deleteServiceConnection(connectionId); removeService(); void server.stop(true); for (const folder of folders) rmSync(folder, { recursive: true, force: true }); });

const stage: Stage = { id: 'refresh', name: 'Refresh', agent_id: '', kind: 'refresh' };
let made = 0;
function branchTask(file = 'swim.txt'): { task: Task; worktree: string } {
  made += 1;
  git(seed, 'push', '-q', 'origin', `+${BASE}:refs/heads/${BASE}`);
  const worktree = clone();
  git(worktree, 'checkout', '-qb', BRANCH);
  commit(worktree, file, `paddle ${made}\n`);
  git(worktree, 'push', '-q', '-f', 'origin', BRANCH);
  const created = createTask({ project_id: project.id, title: `Refresh ${made}` });
  setTask(created.id, { worktree, branch: BRANCH });
  openedByStep({ site: SITE, repo: REPO, host: SERVICE, number: NUMBER, url: `${SITE}/${REPO}/pull/${NUMBER}`, head_ref: BRANCH, title: 'Swim' }, created.id);
  return { task: { ...created, worktree, branch: BRANCH }, worktree };
}
const moveBase = (file: string, text: string) => { commit(seed, file, text); git(seed, 'push', '-q', 'origin', BASE); };
const step = (task: Task) => refreshStep(task, stage, { project, since: Date.now(), withinMs: 60_000 });
const gate = (task: Task) => freshGate(task, project, { ...stage, id: 'fresh', name: 'Fresh', kind: 'fresh' });
const outcome = (done: StepResult) => (done.kind === RESULT.ends ? done.outcome : done.kind);
beforeEach(() => { conclusions.clear(); });

test('a branch that already holds the base passes when CI is green on its head', async () => {
  const { task, worktree } = branchTask();
  conclusions.set(headOf(worktree, 'HEAD'), 'success');
  const done = await step(task);
  expect(outcome(done)).toBe('pass');
  expect(done.kind === RESULT.ends && done.note).toContain(m().refreshGreen(BASE));
}, TEST_WITHIN_MS);

test('green on an old base does not pass: the base is merged in and CI is awaited on the new head', async () => {
  const { task, worktree } = branchTask();
  const old = headOf(worktree, 'HEAD');
  conclusions.set(old, 'success');
  moveBase('other.txt', 'merged meanwhile\n');
  const first = await step(task);
  expect(first.kind).toBe(RESULT.waits);
  expect(first.kind === RESULT.waits && first.stays).toBe(true);
  const fresh = headOf(origin, BRANCH);
  expect(fresh).not.toBe(old);
  expect(git(worktree, 'merge-base', '--is-ancestor', headOf(origin, BASE), fresh)).toBe('');
  const pending = await step(task);
  expect(pending.kind === RESULT.waits && pending.stays).toBe(true);
  conclusions.set(fresh, 'success');
  expect(outcome(await step(task))).toBe('pass');
}, TEST_WITHIN_MS);

test('a base that moves again while CI runs is merged again before anything passes', async () => {
  const { task, worktree } = branchTask();
  conclusions.set(headOf(worktree, 'HEAD'), 'success');
  moveBase('first.txt', 'one\n');
  expect((await step(task)).kind).toBe(RESULT.waits);
  const between = headOf(origin, BRANCH);
  conclusions.set(between, 'success');
  moveBase('second.txt', 'two\n');
  expect((await step(task)).kind).toBe(RESULT.waits);
  expect(headOf(origin, BRANCH)).not.toBe(between);
}, TEST_WITHIN_MS);

test('a conflict with the base goes back to the worker with the files', async () => {
  const { task, worktree } = branchTask('shared.txt');
  conclusions.set(headOf(worktree, 'HEAD'), 'success');
  moveBase('shared.txt', `the base says otherwise ${made}\n`);
  const done = await step(task);
  expect(outcome(done)).toBe('conflict');
  expect(done.kind === RESULT.ends && done.input).toContain('shared.txt');
}, TEST_WITHIN_MS);

test('red CI on the fresh head fails the step back to the worker', async () => {
  const { task, worktree } = branchTask();
  conclusions.set(headOf(worktree, 'HEAD'), 'failure');
  expect(outcome(await step(task))).toBe('fail');
}, TEST_WITHIN_MS);

test('the gate passes green on a fresh base and records it as evidence', async () => {
  const { task, worktree } = branchTask();
  conclusions.set(headOf(worktree, 'HEAD'), 'success');
  expect(outcome(await gate(task))).toBe('pass');
  expect(evidenceValue(task.id, 'fresh.status')).toBe('passed');
}, TEST_WITHIN_MS);

test('the gate catches green on an old base without changing the branch', async () => {
  const { task, worktree } = branchTask();
  const old = headOf(worktree, 'HEAD');
  conclusions.set(old, 'success');
  moveBase('later.txt', 'merged after the checks\n');
  const done = await gate(task);
  expect(outcome(done)).toBe('stale');
  expect(done.kind === RESULT.ends && done.note).toContain(m().freshBaseMoved('Fresh', BASE));
  expect(headOf(origin, BRANCH)).toBe(old);
  expect(evidenceValue(task.id, 'fresh.status')).toBe('failed');
}, TEST_WITHIN_MS);

test('the gate does not pass while CI on the head still runs', async () => {
  const { task } = branchTask();
  expect(outcome(await gate(task))).toBe('stale');
}, TEST_WITHIN_MS);

const history = (task: Task) => listEvents(task.id).map((one) => one.text).join('\n');
const merging = (worktree: string) => existsSync(join(worktree, '.git', 'MERGE_HEAD'));
const pushElsewhere = () => {
  const other = clone();
  git(other, 'checkout', '-q', BRANCH);
  commit(other, 'elsewhere.txt', 'pushed by someone else\n');
  git(other, 'push', '-q', 'origin', BRANCH);
  return headOf(origin, BRANCH);
};

test('a clean merge of the base is pushed without force and said in the history', async () => {
  const { task, worktree } = branchTask();
  const old = headOf(worktree, 'HEAD');
  moveBase('calm.txt', 'calm water\n');
  expect((await step(task)).kind).toBe(RESULT.waits);
  const pushed = headOf(origin, BRANCH);
  expect(git(worktree, 'merge-base', '--is-ancestor', old, pushed)).toBe('');
  expect(history(task)).toContain(m().refreshMerged(BASE, pushed.slice(0, 7)));
}, TEST_WITHIN_MS);

test('a conflict in files only a person changes is held for a person and the merge is undone', async () => {
  const { task, worktree } = branchTask('AGENTS.md');
  const old = headOf(worktree, 'HEAD');
  moveBase('AGENTS.md', `the base says otherwise ${made}\n`);
  const done = await step(task);
  expect(done.kind).toBe(RESULT.holds);
  expect(done.kind === RESULT.holds && done.text).toBe(m().refreshProtected('Refresh', 'AGENTS.md'));
  expect(merging(worktree)).toBe(false);
  expect(headOf(origin, BRANCH)).toBe(old);
}, TEST_WITHIN_MS);

test('a refused push is held with the reason and never forced over the branch', async () => {
  const { task } = branchTask();
  moveBase('ripple.txt', 'ripple\n');
  const theirs = pushElsewhere();
  const done = await step(task);
  expect(done.kind).toBe(RESULT.holds);
  expect(done.kind === RESULT.holds && done.text).toContain(REPO);
  expect(headOf(origin, BRANCH)).toBe(theirs);
}, TEST_WITHIN_MS);

const watchPull = (task: Task) => pullsOfTask(task.id)[0] ?? (() => { throw new Error('no pull'); })();
const freshOf = (worktree: string): PullRead => ({ head: { sha: headOf(worktree, 'HEAD') } }) as PullRead;
const watchBase = (task: Task, worktree: string) => baseConflict(task, { ...watchPull(task), base_ref: BASE }, freshOf(worktree), limitsOf());

test('the watch merges a clean base, pushes without force and settles the conflict', async () => {
  const { task, worktree } = branchTask();
  const old = headOf(worktree, 'HEAD');
  moveBase('reeds.txt', 'reeds\n');
  const found = await watchBase(task, worktree);
  expect(found).toMatchObject({ key: 'conflict', sign: `conflict@${old}`, kind: 'conflict', title: BASE, detail: '', person: '', settled: m().watchBaseMerged(BASE) });
  expect(git(worktree, 'merge-base', '--is-ancestor', old, headOf(origin, BRANCH))).toBe('');
  expect(git(worktree, 'merge-base', '--is-ancestor', headOf(origin, BASE), headOf(origin, BRANCH))).toBe('');
  expect(history(task)).toContain(m().watchBaseMerged(BASE));
}, TEST_WITHIN_MS);

test('the watch sends a conflict with the base to the agent with the files', async () => {
  const { task, worktree } = branchTask('shared.txt');
  moveBase('shared.txt', `the base says otherwise ${made}\n`);
  const found = await watchBase(task, worktree);
  expect(found).toMatchObject({ key: 'conflict', kind: 'conflict', title: BASE, detail: 'shared.txt', person: '', files: ['shared.txt'] });
  expect(found?.settled).toBeUndefined();
}, TEST_WITHIN_MS);

test('the watch hands a conflict in files only a person changes to the person and undoes the merge', async () => {
  const { task, worktree } = branchTask('AGENTS.md');
  const old = headOf(worktree, 'HEAD');
  moveBase('AGENTS.md', `the base says otherwise ${made}\n`);
  const found = await watchBase(task, worktree);
  expect(found).toMatchObject({ detail: 'AGENTS.md', person: m().watchProtectedReason, files: ['AGENTS.md'] });
  expect(merging(worktree)).toBe(false);
  expect(headOf(origin, BRANCH)).toBe(old);
}, TEST_WITHIN_MS);

test('the watch hands a refused push to the person and never forces the branch', async () => {
  const { task, worktree } = branchTask();
  moveBase('lily.txt', 'lily\n');
  const theirs = pushElsewhere();
  const found = await watchBase(task, worktree);
  expect(found?.person).toBe(m().watchProtectedReason);
  expect(found?.detail).toContain(REPO);
  expect(found?.settled).toBeUndefined();
  expect(headOf(origin, BRANCH)).toBe(theirs);
}, TEST_WITHIN_MS);

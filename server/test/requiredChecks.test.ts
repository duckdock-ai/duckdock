import { afterAll, beforeEach, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { seal } from '../src/agents/connections.js';
import { createProject, createServiceConnection, createTask, deleteServiceConnection, openedByStep, setServiceConnection, setTask, type Stage } from '../src/db.js';
import { checksStep } from '../src/hosting/checksStep.js';
import { allCheckRuns, checksVerdict, requiredChecks, type CommitStatus } from '../src/hosting/githubChecks.js';
import type { CheckRun } from '../src/hosting/githubWatch.js';
import { getLanguage, m, setLanguage } from '../src/platform/i18n.js';
import { github } from '../src/services/catalog/github.js';
import { addService } from '../src/services/serviceRegistry.js';
import { RESULT } from '../src/shapes/stepResult.shared.js';
import { git, repository } from './instance.js';

const SERVICE = 'test.hub';
const SITE = 'https://hub.test';
const REPO = 'duck/pond';
const BASE = 'main';
const ACTIONS = 15368;
const OTHER_APP = 99;
const MANY = 130;
const before = getLanguage();
setLanguage('en');

interface Hub { protection: unknown; rules: unknown[]; runs: CheckRun[]; statuses: CommitStatus[]; head: string; shortTotal: boolean }
const hub: Hub = { protection: null, rules: [], runs: [], statuses: [], head: '', shortTotal: false };
const pageOf = <T>(all: T[], url: URL): T[] => { const size = Number(url.searchParams.get('per_page') ?? 30); const page = Number(url.searchParams.get('page') ?? 1); return all.slice((page - 1) * size, page * size); };
const server = Bun.serve({
  port: 0, hostname: '127.0.0.1',
  fetch: (request) => {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path.endsWith(`/branches/${BASE}`) && !path.includes('/rules/')) return Response.json({ name: BASE, protected: hub.protection !== null, ...(hub.protection ? { protection: hub.protection } : {}) });
    if (path.endsWith(`/rules/branches/${BASE}`)) return Response.json(pageOf(hub.rules, url));
    if (path.endsWith('/check-runs')) return Response.json({ total_count: hub.runs.length + (hub.shortTotal ? 1 : 0), check_runs: pageOf(hub.runs, url) });
    if (path.endsWith('/status')) return Response.json({ state: 'pending', total_count: hub.statuses.length, statuses: pageOf(hub.statuses, url) });
    if (path.endsWith('/pulls/7')) return Response.json({ number: 7, title: 'Swim', html_url: `${SITE}/${REPO}/pull/7`, state: 'open', merged_at: null, user: { login: 'duck' }, created_at: '', updated_at: '', head: { ref: 'swim', sha: hub.head, repo: null }, base: { ref: BASE } });
    return new Response('{}', { status: 404 });
  },
});
const address = `http://127.0.0.1:${server.port}`;
const removeService = addService({ ...github, id: SERVICE, base: address, fields: [...github.fields, { key: 'site', fallback: SITE }], test: { ...github.test, url: `${address}/user` } });
const connectionId = createServiceConnection({ service: SERVICE, name: 'Hub', fields: seal(JSON.stringify({ token: 'made-up-token', site: SITE })), person_id: '' });
setServiceConnection(connectionId, { ok: 1, checked: Date.now() });
const hostConnection = { id: connectionId, viewer: '' };
const worktree = repository({ 'README.md': 'pond\n' });
const project = createProject({ name: 'Checks', repo_path: worktree, base_branch: BASE, slots: 1 });
afterAll(() => { setLanguage(before); deleteServiceConnection(connectionId); removeService(); void server.stop(true); rmSync(worktree, { recursive: true, force: true }); });

const run = (name: string, conclusion: string | null, app = ACTIONS, status = 'completed'): CheckRun => ({ id: Math.floor(Math.random() * 1e9), name, status, conclusion, details_url: `${SITE}/${REPO}/runs/${name}`, app: { slug: app === ACTIONS ? 'github-actions' : 'other', id: app }, output: { title: null, summary: null } });
const requireBuild = () => { hub.rules = [{ type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'build', integration_id: ACTIONS }] } }]; };
let made = 0;
function taskWithPull(settings: Record<string, string> = {}) {
  made += 1;
  const task = createTask({ project_id: project.id, title: `Checks ${made}` });
  setTask(task.id, { worktree, branch: 'swim' });
  const repo = `${REPO}${made}`;
  openedByStep({ site: SITE, repo, host: SERVICE, number: 7, url: `${SITE}/${repo}/pull/7`, head_ref: 'swim', title: 'Swim' }, task.id);
  const stage: Stage = { id: 'checks', name: 'Checks', agent_id: '', kind: 'checks', settings };
  return { task: { ...task, worktree, branch: 'swim' }, stage };
}
const step = (settings: Record<string, string> = {}) => { const { task, stage } = taskWithPull(settings); return checksStep(task, stage, Date.now(), 60_000); };
beforeEach(() => { hub.protection = null; hub.rules = []; hub.runs = []; hub.statuses = []; hub.shortTotal = false; hub.head = git(worktree, 'rev-parse', 'HEAD').trim(); });

test('required checks come from branch protection and rulesets together', async () => {
  hub.protection = { required_status_checks: { contexts: ['lint'], checks: [{ context: 'test', app_id: ACTIONS }] } };
  requireBuild();
  const read = await requiredChecks(hostConnection, REPO, BASE, Date.now() + 1);
  expect(read.source).toBe('rules');
  expect(read.required.map((one) => one.context).sort()).toEqual(['build', 'lint', 'test']);
});

test('a required check that has not started keeps the step waiting', async () => {
  requireBuild();
  hub.runs = [run('lint', 'success')];
  expect((await step()).kind).toBe(RESULT.waits);
});

test('an optional failed check does not fail the step', async () => {
  requireBuild();
  hub.runs = [run('build', 'success'), run('preview', 'failure')];
  const done = await step();
  expect(done.kind).toBe(RESULT.ends);
  expect(done.kind === RESULT.ends && done.outcome).toBe('pass');
  expect(done.kind === RESULT.ends && done.note).toContain(m().checksOptionalFailed('preview'));
});

test('a required failure fails the step with its log link', async () => {
  requireBuild();
  hub.runs = [run('build', 'failure')];
  const done = await step();
  expect(done.kind === RESULT.ends && done.outcome).toBe('fail');
  expect(done.kind === RESULT.ends && done.input).toContain(`${SITE}/${REPO}/runs/build`);
});

test('a push from outside the task holds the step as moved', async () => {
  requireBuild();
  hub.runs = [run('build', 'success')];
  hub.head = 'f'.repeat(40);
  const done = await step();
  expect(done.kind).toBe(RESULT.holds);
  expect(done.kind === RESULT.holds && done.text).toContain('fffffff');
});

test('check runs are read across pages and an incomplete read is not success', async () => {
  hub.runs = Array.from({ length: MANY }, (_, at) => run(`job ${at}`, 'success'));
  expect((await allCheckRuns(hostConnection, REPO, hub.head)).length).toBe(MANY);
  hub.shortTotal = true;
  expect(allCheckRuns(hostConnection, REPO, hub.head)).rejects.toThrow();
  hub.runs = [run('build', 'success')];
  requireBuild();
  expect((await step()).kind).toBe(RESULT.waits);
});

test('legacy statuses count for a required context', () => {
  const verdict = checksVerdict([{ context: 'ci/legacy', app: null }], [], [{ context: 'ci/legacy', state: 'success', target_url: null }]);
  expect(verdict.kind).toBe('pass');
});

test('a branch without rules waits for all checks and says so', async () => {
  hub.runs = [run('build', 'success'), run('lint', 'success')];
  const done = await step();
  expect(done.kind === RESULT.ends && done.outcome).toBe('pass');
  expect(done.kind === RESULT.ends && done.note).toContain(m().checksNoRules(BASE));
  hub.runs = [run('build', 'success'), run('lint', 'failure')];
  expect((await step()).kind === RESULT.ends).toBe(true);
});

test('without rules and checks_without_rules=hold the step stops', async () => {
  hub.runs = [run('build', 'success')];
  const done = await step({ checks_without_rules: 'hold' });
  expect(done.kind).toBe(RESULT.holds);
  expect(done.kind === RESULT.holds && done.text).toBe(m().checksNoRulesHeld(BASE));
});

test('a required check bound to an app ignores a same-named run of another app', () => {
  const verdict = checksVerdict([{ context: 'build', app: ACTIONS }], [run('build', 'success', OTHER_APP)], []);
  expect(verdict.kind).toBe('wait');
  expect(verdict.required[0]?.state).toBe('missing');
});

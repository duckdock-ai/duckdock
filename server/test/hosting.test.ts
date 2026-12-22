import { afterAll, beforeAll, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { z } from 'zod';
import { git, repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const STEP_WITHIN_MS = 20_000;
const TEST_WITHIN_MS = 60_000;
const EXECUTABLE = 0o755;
const PULL_URL = 'https://github.com/duck/pond/pull/1';
const HOSTING_TOOL = `#!/bin/sh
case "$1 $2" in
  "--version ") echo "gh stand-in" ;;
  "pr view") [ -f "$HOSTING_STATE/open" ] && printf '{"url":"${PULL_URL}","state":"OPEN"}' || exit 1 ;;
  "pr create") touch "$HOSTING_STATE/open"; echo "$@" > "$HOSTING_STATE/created"; echo "${PULL_URL}" ;;
  "repo view") printf '{"viewerPermission":"READ"}' ;;
  "api -X") echo "duck-fork/pond" ;;
  *) exit 2 ;;
esac
`;

const taskShape = z.object({ id: z.string(), status: z.string(), stage_id: z.string().nullable(), wake: z.number().nullable().optional(), pulls: z.array(z.object({ number: z.number(), repo: z.string(), url: z.string(), checks: z.string(), checks_counts: z.object({ passed: z.number(), skipped: z.number() }), origin: z.string(), state: z.string() })).default([]) });
const stateShape = z.object({ tasks: z.array(taskShape) });
const pipelineShape = z.object({ id: z.string(), stages: z.array(z.object({ id: z.string(), name: z.string() })) });
const projectShape = z.object({ id: z.string() });
type Task = z.infer<typeof taskShape>;

const CONCLUSIONS: Record<string, { status: string; conclusion: string | null }> = { pass: { status: 'completed', conclusion: 'success' }, skipping: { status: 'completed', conclusion: 'skipped' }, fail: { status: 'completed', conclusion: 'failure' }, pending: { status: 'in_progress', conclusion: null } };
let checks: { name: string; bucket: string }[] = [];
let remotePath = '';
let slug = '';
const pushedHead = () => (Bun.spawnSync(['git', 'for-each-ref', '--format=%(objectname)', `refs/heads/duckdock/*/${slug}`], { cwd: remotePath }).stdout.toString().trim());
const hub = Bun.serve({
  port: 0, hostname: '127.0.0.1',
  fetch: (request) => {
    const path = new URL(request.url).pathname;
    if (path === '/user') return Response.json({ login: 'duck' });
    if (path === '/repos/duck/pond/pulls/1') return Response.json({ number: 1, title: 'Goes out', html_url: PULL_URL, state: 'open', merged_at: null, user: { login: 'duck' }, created_at: '', updated_at: '', head: { ref: 'x', sha: pushedHead(), repo: null }, base: { ref: 'main' } });
    if (path === '/repos/duck/pond/branches/main') return Response.json({ name: 'main', protected: false });
    if (path === '/repos/duck/pond/rules/branches/main') return Response.json([]);
    if (path.endsWith('/check-runs')) return Response.json({ total_count: checks.length, check_runs: checks.map((one, at) => ({ id: at + 1, name: one.name, details_url: `${PULL_URL}/checks`, app: { slug: 'github-actions', id: 1 }, output: { title: null, summary: null }, ...(CONCLUSIONS[one.bucket] ?? { status: 'queued', conclusion: null }) })) });
    if (path.endsWith('/status')) return Response.json({ state: 'pending', total_count: 0, statuses: [] });
    return new Response('{}', { status: 404 });
  },
});

let dock: Instance;
let repo: string;
let remote: string;
let state: string;
let projectId: string;
let pipelineId: string;
let stageIds: Record<string, string>;

beforeAll(async () => {
  state = mkdtempSync(join(tmpdir(), 'duckdock-hosting-'));
  writeFileSync(join(state, 'gh'), HOSTING_TOOL);
  chmodSync(join(state, 'gh'), EXECUTABLE);
  dock = await startInstance({ PATH: `${state}${delimiter}${process.env.PATH ?? ''}`, HOSTING_STATE: state, DUCKDOCK_GITHUB_API: `http://127.0.0.1:${hub.port}` });
  repo = repository({ 'README.md': 'A repository for tests\n' });
  remote = mkdtempSync(join(tmpdir(), 'duckdock-remote-'));
  git(remote, 'init', '-q', '--bare');
  remotePath = remote;
  git(repo, 'remote', 'add', 'origin', remote);
  await dock.call('service.connect', { service: 'github', name: 'GitHub', values: { token: 'made-up' }, for: 'shared' }, z.object({ ok: z.literal(true) }));
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Hosting' }, projectShape)).id;
  const pipeline = await dock.call('pipeline.save', {
    project_id: projectId,
    name: 'Through a pull request',
    purpose: 'The change goes out as a pull request and waits for its checks.',
    steps: [
      { name: 'Change', type: 'command', settings: { command: "date +%s%N > MADE.txt && git add -A && git -c user.name=Test -c user.email=test@example.invalid commit -qm 'Made'" } },
      { name: 'Pull request', type: 'pull' },
      { name: 'Checks', type: 'checks' },
      { name: 'Accept', type: 'human' },
    ],
  }, pipelineShape);
  pipelineId = pipeline.id;
  stageIds = Object.fromEntries(pipeline.stages.map((s) => [s.name, s.id]));
});

afterAll(async () => {
  await dock.stop();
  void hub.stop(true);
  for (const folder of [repo, remote, state]) rmSync(folder, { recursive: true, force: true });
});

const checksSay = (rows: { name: string; bucket: string }[]) => { checks = rows; };
const started = (title: string) => { slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-'); return dock.call('task.create', { project_id: projectId, title, pipeline: pipelineId, start: true }, taskShape); };
const taskNow = async (id: string) => (await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === id);
const taskAt = (id: string, held: (task: Task) => boolean, what: string) => until(async () => { const task = await taskNow(id); return task && held(task) ? task : undefined; }, STEP_WITHIN_MS, what);

test('the branch is pushed, a pull request is opened and passing checks let the task on', async () => {
  checksSay([{ name: 'build', bucket: 'pass' }, { name: 'docs', bucket: 'skipping' }]);
  const task = await started('Goes out');
  const waiting = await taskAt(task.id, (t) => t.status === 'review', 'the task to reach the person');
  expect(waiting.stage_id).toBe(stageIds.Accept ?? '');
  expect(waiting.pulls).toMatchObject([{ number: 1, repo: 'duck/pond', url: PULL_URL, checks: 'passing', checks_counts: { passed: 2, skipped: 0 }, origin: 'step', state: 'open' }]);
  expect(git(remote, 'branch', '--list', 'duckdock/*')).toContain('goes-out');
}, TEST_WITHIN_MS);

test('a person who may not write to the repository gets the branch pushed to their fork and the pull request opened from it', async () => {
  rmSync(join(state, 'open'), { force: true });
  const hosts = mkdtempSync(join(tmpdir(), 'duckdock-github-'));
  for (const slug of ['duck/pond', 'duck-fork/pond']) git(hosts, 'init', '-q', '--bare', `${slug}.git`);
  const contributor = repository({ 'README.md': 'A repository a contributor cannot push to\n' });
  git(contributor, 'config', `url.${hosts}/.insteadOf`, 'https://github.com/');
  git(contributor, 'remote', 'add', 'origin', 'https://github.com/duck/pond.git');
  const project = await dock.call('project.create', { repo_path: contributor, name: 'Contributor' }, projectShape);
  const flow = await dock.call('pipeline.save', { project_id: project.id, name: 'From a fork', steps: [{ name: 'Change', type: 'command', settings: { command: "date +%s%N > MADE.txt && git add -A && git -c user.name=Test -c user.email=test@example.invalid commit -qm 'Made'" } }, { name: 'Pull request', type: 'pull' }, { name: 'Accept', type: 'human' }] }, pipelineShape);
  const task = await dock.call('task.create', { project_id: project.id, title: 'From the fork', pipeline: flow.id, start: true }, taskShape);
  await taskAt(task.id, (t) => t.status === 'review', 'the task to reach the person');
  expect(git(join(hosts, 'duck-fork/pond.git'), 'branch', '--list')).toContain('from-the-fork');
  expect(git(join(hosts, 'duck/pond.git'), 'branch', '--list')).toBe('');
  expect(readFileSync(join(state, 'created'), 'utf8')).toContain('--repo duck/pond --head duck-fork:duckdock/');
  rmSync(hosts, { recursive: true, force: true });
  rmSync(contributor, { recursive: true, force: true });
}, TEST_WITHIN_MS);

test('while a check is still running the task waits without a slot', async () => {
  checksSay([{ name: 'build', bucket: 'pending' }]);
  const task = await started('Waits');
  const parked = await taskAt(task.id, (t) => t.status === 'ready' && t.stage_id === (stageIds.Checks ?? ''), 'the task to park at the checks');
  expect(parked.wake ?? 0).toBeGreaterThan(Date.now());
}, TEST_WITHIN_MS);

test('a failed check stops the task before the person is asked to accept', async () => {
  checksSay([{ name: 'build', bucket: 'fail' }]);
  const task = await started('Breaks');
  const stopped = await taskAt(task.id, (t) => t.status === 'review' || t.status === 'blocked', 'the task to stop');
  expect(stopped.stage_id).toBe(stageIds.Checks ?? '');
}, TEST_WITHIN_MS);

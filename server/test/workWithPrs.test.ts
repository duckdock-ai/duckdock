import { afterAll, beforeAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { git, repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const TEST_WITHIN_MS = 240_000;
const WAIT_MS = 100_000;
const WATCH_SETTLES_MS = 2000;
const SITE = 'https://github.com';
const REPO = 'duck/pond';
const NUMBER = 31;
const idShape = z.object({ id: z.string() });
const taskShape = z.object({ id: z.string(), status: z.string(), stage_id: z.string().nullable(), branch: z.string().nullable() });
const stateShape = z.object({ tasks: z.array(taskShape) });
const eventsShape = z.array(z.object({ text: z.string() }));

let origin = '';
const hub = { open: false, merged: false, mergedSha: '', mergedMethod: '', head: 'duckdock', green: new Set<string>(), calls: [] as string[] };
const headOf = (ref: string) => spawnSync('git', ['rev-parse', '--verify', '--quiet', ref], { cwd: origin, encoding: 'utf8' }).stdout.trim();
const pullBody = () => ({
  number: NUMBER, node_id: `PR_${NUMBER}`, title: 'Paddle', html_url: `${SITE}/${REPO}/pull/${NUMBER}`, state: hub.merged ? 'closed' : 'open', draft: false, merged_at: hub.merged ? new Date().toISOString() : null,
  user: { login: 'duckdock[bot]', type: 'Bot' }, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), body: '', maintainer_can_modify: true, author_association: 'NONE',
  mergeable: true, mergeable_state: 'clean', head: { ref: hub.head, sha: headOf(hub.head), repo: { full_name: REPO, clone_url: `${SITE}/${REPO}.git` } }, base: { ref: 'main' }, requested_reviewers: [], labels: [],
});
const runsOf = (sha: string) => (hub.green.has(sha) ? [{ id: 7, name: 'test', status: 'completed', conclusion: 'success', details_url: null, app: { slug: 'github-actions', id: 15368 }, output: { title: null, summary: null } }] : []);
async function repos(request: Request, path: string): Promise<Response> {
  if (path === `/pulls/${NUMBER}/merge` && request.method === 'PUT') {
    const asked = z.object({ sha: z.string(), merge_method: z.string() }).parse(await request.json());
    if (asked.sha !== headOf(hub.head)) return Response.json({ message: 'Head branch was modified' }, { status: 409 });
    hub.merged = true; hub.mergedSha = asked.sha; hub.mergedMethod = asked.merge_method;
    return Response.json({ sha: 'f'.repeat(40), merged: true });
  }
  if (path === `/pulls/${NUMBER}`) return Response.json(pullBody());
  if (path === '/pulls') return Response.json(hub.open ? [pullBody()] : []);
  if (path === '/rules/branches/main') return Response.json([]);
  if (path === '/branches/main') return Response.json({ name: 'main', protected: false, commit: { sha: headOf('main') } });
  const runs = /^\/commits\/([0-9a-f]+)\/check-runs$/.exec(path);
  if (runs) { const list = runsOf(runs[1] ?? ''); return Response.json({ total_count: list.length, check_runs: list }); }
  if (/^\/commits\/[0-9a-f]+\/status$/.test(path)) return Response.json({ state: 'pending', total_count: 0, statuses: [] });
  return Response.json({ message: 'Not Found' }, { status: 404 });
}
const host = Bun.serve({
  hostname: '127.0.0.1', port: 0,
  fetch: async (request) => {
    const url = new URL(request.url);
    hub.calls.push(`${request.method} ${url.pathname}`);
    if (url.pathname === '/user') return Response.json({ login: 'duckdock[bot]' });
    if (url.pathname === '/graphql') return Response.json({ data: { repository: { pullRequest: { reviewThreads: { nodes: [] } } } } });
    if (url.pathname.startsWith(`/repos/${REPO}`)) return repos(request, url.pathname.slice(`/repos/${REPO}`.length));
    return Response.json({ message: 'Not Found' }, { status: 404 });
  },
});

const fakeHost = `#!/bin/sh
case "$*" in
  --version*) echo "gh version 0"; exit 0 ;;
  "pr create"*) touch "$FAKE_GH_DIR/open"; echo "${SITE}/${REPO}/pull/${NUMBER}"; exit 0 ;;
  *"--json url,state"*) [ -f "$FAKE_GH_DIR/open" ] && echo '{"url":"${SITE}/${REPO}/pull/${NUMBER}","state":"OPEN"}' && exit 0; exit 1 ;;
esac
exit 1
`;

let dock: Instance;
let repo = '';
let fake = '';
let projectId = '';
const taskOf = async (id: string) => (await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === id);
const historyOf = async (id: string) => (await dock.get(`/api/tasks/${id}/events`, eventsShape)).map((one) => one.text).join('\n');

beforeAll(async () => {
  origin = mkdtempSync(join(tmpdir(), 'duckdock-prs-origin-'));
  git(origin, 'init', '-q', '--bare', '-b', 'main');
  fake = mkdtempSync(join(tmpdir(), 'duckdock-prs-gh-'));
  mkdirSync(join(fake, 'bin'));
  writeFileSync(join(fake, 'bin', 'gh'), fakeHost);
  chmodSync(join(fake, 'bin', 'gh'), 0o755);
  repo = repository({ 'README.md': 'The pond\n' });
  git(repo, 'remote', 'add', 'origin', `${SITE}/${REPO}.git`);
  git(repo, 'config', `url.${origin}.insteadOf`, `${SITE}/${REPO}.git`);
  git(repo, 'push', '-q', 'origin', 'main');
  dock = await startInstance({ DUCKDOCK_GITHUB_API: `http://127.0.0.1:${host.port}`, PATH: `${join(fake, 'bin')}:${process.env.PATH ?? ''}`, FAKE_GH_DIR: fake });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Pond' }, idShape)).id;
  await dock.call('project.update', { id: projectId, isolation: 'off' }, z.unknown());
  await dock.call('service.connect', { service: 'github', name: 'GitHub', values: { token: 'made-up' }, for: 'shared' }, z.object({ ok: z.literal(true) }));
}, TEST_WITHIN_MS);

afterAll(async () => {
  await dock.stop();
  await host.stop(true);
  for (const folder of [repo, origin, fake]) rmSync(folder, { recursive: true, force: true });
});

test('a task goes through PR, watch, refresh and the fresh gate, and only the head that holds the moved base is merged', async () => {
  const pipeline = await dock.call('pipeline.save', {
    project_id: projectId, name: 'Through a request', purpose: 'Write, open a request, keep it fresh and merge it.',
    steps: [
      { name: 'Write', type: 'command', settings: { command: 'echo paddle > paddle.txt' } },
      { name: 'Request', type: 'pull', settings: { pull_branch: 'feat/paddle' } },
      { name: 'Watch', type: 'watch', settings: { watch_until: 'green' } },
      { name: 'Refresh', type: 'refresh', settings: { checks_scope: 'all' } },
      { name: 'Fresh', type: 'fresh', settings: { checks_scope: 'all' }, next: { stale: 'Refresh' } },
      { name: 'Decide', type: 'human' },
      { name: 'Merge', type: 'merge', settings: { merge_through: 'pull', merge_method: 'squash' } },
    ],
  }, idShape);
  hub.head = 'feat/paddle';
  const task = await dock.call('task.create', { project_id: projectId, title: 'Teach paddling', pipeline: pipeline.id, start: true }, idShape);
  await until(async () => (headOf('feat/paddle') ? true : undefined), WAIT_MS, 'the request branch');
  hub.open = true;
  const old = headOf('feat/paddle');
  await until(async () => ((await historyOf(task.id)).includes('until the checks are green') ? true : undefined), WAIT_MS, 'the watch to start');
  await Bun.sleep(WATCH_SETTLES_MS);
  writeFileSync(join(repo, 'other.txt'), 'merged meanwhile\n');
  git(repo, 'add', '-A');
  git(repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Another request');
  git(repo, 'push', '-q', 'origin', 'main');
  hub.green.add(old);
  await until(async () => (headOf('feat/paddle') !== old ? true : undefined), WAIT_MS, 'the refresh to merge the moved base');
  const fresh = headOf('feat/paddle');
  expect(git(origin, 'merge-base', '--is-ancestor', headOf('main'), fresh)).toBe('');
  expect((await taskOf(task.id))?.status).not.toBe('review');
  hub.green.add(fresh);
  await until(async () => ((await taskOf(task.id))?.status === 'review' ? true : undefined), WAIT_MS, 'the person step');
  await dock.call('task.approve', { id: task.id }, z.unknown());
  await until(async () => ((await taskOf(task.id))?.status === 'done' ? true : undefined), WAIT_MS, 'the merge');
  expect(hub.mergedSha).toBe(fresh);
  expect(hub.mergedMethod).toBe('squash');
  const history = await historyOf(task.id);
  expect(history.split('\n').filter((line) => line.startsWith('Moved In progress → Queued by DuckDock') && !line.includes('next step')).length).toBe(0);
  expect(history).toContain('Merged the base main into the branch and pushed it');
  expect(history).toContain('until the checks are green');
  expect(hub.calls.filter((call) => call.startsWith('PUT'))).toEqual([`PUT /repos/${REPO}/pulls/${NUMBER}/merge`]);
}, TEST_WITHIN_MS);

import { afterAll, beforeAll, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { z } from 'zod';
import { git, repository, startInstance, until, type Instance } from './instance.js';

const STEP_WITHIN_MS = 20_000;
const TEST_WITHIN_MS = 60_000;
const EXECUTABLE = 0o755;
const PULL_URL = 'https://github.com/duck/pond/pull/1';
const HOSTING_TOOL = `#!/bin/sh
case "$1 $2" in
  "--version ") echo "gh stand-in" ;;
  "pr view") [ -f "$HOSTING_STATE/open" ] && printf '{"url":"${PULL_URL}","state":"OPEN"}' || exit 1 ;;
  "pr create") touch "$HOSTING_STATE/open"; echo "${PULL_URL}" ;;
  "pr checks") cat "$HOSTING_STATE/checks" ;;
  *) exit 2 ;;
esac
`;

const taskShape = z.object({ id: z.string(), status: z.string(), stage_id: z.string().nullable(), wake: z.number().nullable().optional(), pulls: z.array(z.object({ number: z.number(), repo: z.string(), url: z.string(), checks: z.string(), checks_counts: z.object({ passed: z.number(), skipped: z.number() }), origin: z.string(), state: z.string() })).default([]) });
const stateShape = z.object({ tasks: z.array(taskShape) });
const pipelineShape = z.object({ id: z.string(), stages: z.array(z.object({ id: z.string(), name: z.string() })) });
const projectShape = z.object({ id: z.string() });
type Task = z.infer<typeof taskShape>;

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
  dock = await startInstance({ PATH: `${state}${delimiter}${process.env.PATH ?? ''}`, HOSTING_STATE: state });
  repo = repository({ 'README.md': 'A repository for tests\n' });
  remote = mkdtempSync(join(tmpdir(), 'duckdock-remote-'));
  git(remote, 'init', '-q', '--bare');
  git(repo, 'remote', 'add', 'origin', remote);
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
  for (const folder of [repo, remote, state]) rmSync(folder, { recursive: true, force: true });
});

const checksSay = (rows: { name: string; bucket: string }[]) => writeFileSync(join(state, 'checks'), JSON.stringify(rows.map((r) => ({ ...r, link: `${PULL_URL}/checks` }))));
const started = (title: string) => dock.call('task.create', { project_id: projectId, title, pipeline: pipelineId, start: true }, taskShape);
const taskNow = async (id: string) => (await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === id);
const taskAt = (id: string, held: (task: Task) => boolean, what: string) => until(async () => { const task = await taskNow(id); return task && held(task) ? task : undefined; }, STEP_WITHIN_MS, what);

test('the branch is pushed, a pull request is opened and passing checks let the task on', async () => {
  checksSay([{ name: 'build', bucket: 'pass' }, { name: 'docs', bucket: 'skipping' }]);
  const task = await started('Goes out');
  const waiting = await taskAt(task.id, (t) => t.status === 'review', 'the task to reach the person');
  expect(waiting.stage_id).toBe(stageIds.Accept ?? '');
  expect(waiting.pulls).toMatchObject([{ number: 1, repo: 'duck/pond', url: PULL_URL, checks: 'passing', checks_counts: { passed: 1, skipped: 1 }, origin: 'step', state: 'open' }]);
  expect(git(remote, 'branch', '--list', 'duckdock/*')).toContain('goes-out');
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

import { afterAll, beforeAll, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { git, repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const STEP_WITHIN_MS = 30_000;
const TEST_WITHIN_MS = 90_000;
const idShape = z.object({ id: z.string() });
const stateShape = z.object({ tasks: z.array(z.object({ id: z.string(), status: z.string() })) });

const fakeHost = `#!/bin/sh
LOG="$FAKE_GH_DIR/calls.log"
echo "$*" >> "$LOG"
case "$*" in
  --version*) echo "gh version 0"; exit 0 ;;
  "pr create"*) touch "$FAKE_GH_DIR/open"; echo "https://github.com/example/app/pull/7"; exit 0 ;;
  "pr merge"*) rm -f "$FAKE_GH_DIR/open"; touch "$FAKE_GH_DIR/merged"; exit 0 ;;
  *"--json state,mergeCommit"*) echo '{"state":"MERGED","mergeCommit":{"oid":"abcdef1234567890"}}'; exit 0 ;;
  *"--json url,state,headRefOid,baseRefName"*)
    [ -f "$FAKE_GH_DIR/open" ] || exit 1
    HEAD=$(cat "$FAKE_GH_DIR/head" 2>/dev/null || git rev-parse HEAD)
    echo "{\\"url\\":\\"https://github.com/example/app/pull/7\\",\\"state\\":\\"OPEN\\",\\"headRefOid\\":\\"$HEAD\\",\\"baseRefName\\":\\"main\\"}"; exit 0 ;;
  *"--json url,state"*) [ -f "$FAKE_GH_DIR/open" ] && echo '{"url":"https://github.com/example/app/pull/7","state":"OPEN"}' && exit 0; exit 1 ;;
esac
exit 1
`;

let dock: Instance;
let repo: string;
let remote: string;
let fake: string;
let projectId: string;

beforeAll(async () => {
  fake = mkdtempSync(join(tmpdir(), 'duckdock-fake-gh-'));
  mkdirSync(join(fake, 'bin'));
  writeFileSync(join(fake, 'bin', 'gh'), fakeHost);
  chmodSync(join(fake, 'bin', 'gh'), 0o755);
  remote = mkdtempSync(join(tmpdir(), 'duckdock-remote-'));
  git(remote, 'init', '-q', '--bare');
  repo = repository({ 'README.md': 'A repository for tests\n' });
  git(repo, 'remote', 'add', 'origin', remote);
  dock = await startInstance({ PATH: `${join(fake, 'bin')}:${process.env.PATH ?? ''}`, FAKE_GH_DIR: fake });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Requests' }, idShape)).id;
}, TEST_WITHIN_MS);

afterAll(async () => {
  await dock.stop();
  for (const folder of [repo, remote, fake]) rmSync(folder, { recursive: true, force: true });
});

test('a pull request opens with its own title, base and draft mark', async () => {
  const pipeline = await dock.call('pipeline.save', {
    project_id: projectId, name: 'Open a request', purpose: 'Write a file and open a request.',
    steps: [{ name: 'Write', type: 'command', settings: { command: 'echo sent > sent.txt' } }, { name: 'Request', type: 'pull', settings: { pull_title: 'Ship {{task.title}}', pull_draft: 'on' } }],
  }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Send it', pipeline: pipeline.id, start: true }, idShape);
  await until(async () => ((await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === task.id)?.status === 'done' ? true : undefined), STEP_WITHIN_MS, 'the request');
  const calls = readFileSync(join(fake, 'calls.log'), 'utf8');
  expect(calls).toContain('pr create --head duckdock/');
  expect(calls).toContain('--base main --title Ship Send it');
  expect(calls).toContain('--draft');
  expect(git(remote, 'branch', '--list', 'duckdock/*')).toContain('duckdock/');
}, TEST_WITHIN_MS);

test('a pull request step on a branch with no changes passes without opening a request', async () => {
  rmSync(join(fake, 'open'), { force: true });
  const pipeline = await dock.call('pipeline.save', {
    project_id: projectId, name: 'Nothing to send', purpose: 'Look and send what changed.',
    steps: [{ name: 'Look', type: 'command', settings: { command: 'true' } }, { name: 'Request', type: 'pull', settings: { pull_title: 'Empty {{task.title}}' } }],
  }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Send nothing', pipeline: pipeline.id, start: true }, idShape);
  await until(async () => ((await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === task.id)?.status === 'done' ? true : undefined), STEP_WITHIN_MS, 'the empty request to pass');
  expect(readFileSync(join(fake, 'calls.log'), 'utf8')).not.toContain('Empty Send nothing');
}, TEST_WITHIN_MS);

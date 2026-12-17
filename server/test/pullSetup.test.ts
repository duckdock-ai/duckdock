import { afterAll, beforeAll, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, createServiceConnection, deleteServiceConnection, listServiceConnections, setServiceConnection } from '../src/db.js';
import { pullSetup } from '../src/hosting/pullCommands.js';
import { run, type Actor } from '../src/platform/command.js';
import { seal } from '../src/agents/connections.js';

const operator: Actor = { kind: 'operator' };
const member: Actor = { kind: 'operator', person: { id: 'p1', name: 'Anna', manage: false, effects: ['read', 'write'] } };
const place = mkdtempSync(join(tmpdir(), 'duckdock-pull-setup-'));
const tools = join(place, 'bin');
const path = process.env.PATH;
const git = (folder: string, ...args: string[]) => { const ran = Bun.spawnSync(['git', '-C', folder, ...args]); if (ran.exitCode !== 0) throw new Error(ran.stderr.toString()); };
function repository(name: string, remotes: Record<string, string>) {
  const folder = join(place, name);
  Bun.spawnSync(['git', 'init', '-q', folder]);
  for (const [remote, url] of Object.entries(remotes)) git(folder, 'remote', 'add', remote, url);
  return createProject({ name, repo_path: folder, base_branch: 'main', slots: 1 }).id;
}
function fakeGh(login: string) {
  Bun.spawnSync(['mkdir', '-p', tools]);
  const file = join(tools, 'gh');
  writeFileSync(file, `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "gh version 2.0.0"; exit 0; fi\nif [ "$1" = "api" ]; then ${login ? `echo ${login}; exit 0` : 'exit 1'}; fi\nexit 1\n`);
  chmodSync(file, 0o755);
}

beforeAll(() => { process.env.PATH = `${tools}:${path ?? ''}`; });
afterAll(() => { process.env.PATH = path; rmSync(place, { recursive: true, force: true }); });

test('this file starts with no code host connection left behind by another test file', () => {
  expect(listServiceConnections().map((c) => `${c.service}:${c.name}`)).toEqual([]);
});

test('a project with no GitHub remote is told how to add one, and that its other remotes are not read', async () => {
  fakeGh('duck');
  const project = repository('pond', { origin: 'https://gitlab.com/duck/pond.git' });
  const { steps } = await run(pullSetup, { project_id: project }, operator);
  const remote = steps.find((step) => step.kind === 'remote');
  expect(remote).toEqual({
    kind: 'remote', folder: join(place, 'pond'), others: [{ remote: 'origin', host: 'gitlab.com' }],
    add: `git -C ${join(place, 'pond')} remote add github https://github.com/duck/pond.git`,
    create: `gh repo create pond --private --source ${join(place, 'pond')} --remote github --push`,
  });
});

test('without access to GitHub the step offers the app and the sign-in of gh on this machine', async () => {
  fakeGh('duck');
  const project = repository('lake', { origin: 'git@github.com:duck/lake.git' });
  const { steps } = await run(pullSetup, { project_id: project }, operator);
  expect(steps.map((step) => step.kind)).toEqual(['access']);
  const access = steps[0];
  expect(access?.kind === 'access' && access.gh).toEqual({ installed: true, login: 'duck', sign_in: 'gh auth login --web --hostname github.com --git-protocol https' });
});

test('gh that is not signed in gets the command that signs it in, and its sign-in is not shown to a member', async () => {
  fakeGh('');
  const project = repository('river', {});
  const { steps } = await run(pullSetup, { project_id: project }, operator);
  const access = steps.find((step) => step.kind === 'access');
  expect(access?.kind === 'access' && access.gh).toEqual({ installed: true, login: '', sign_in: 'gh auth login --web --hostname github.com --git-protocol https' });
  const remote = steps.find((step) => step.kind === 'remote');
  expect(remote?.kind === 'remote' && remote.add).toBe(`git -C ${join(place, 'river')} remote add origin https://github.com/OWNER/river.git`);
  const seen = await run(pullSetup, { project_id: project }, member);
  const theirs = seen.steps.find((step) => step.kind === 'access');
  expect(theirs?.kind === 'access' && theirs.gh).toBeNull();
});

test('a GitHub remote with a working connection needs nothing more', async () => {
  const project = repository('sea', { origin: 'https://github.com/duck/sea.git' });
  const connection = createServiceConnection({ service: 'github', name: 'GitHub', fields: seal(JSON.stringify({ token: 'made-up' })), person_id: '' });
  setServiceConnection(connection, { ok: 1, checked: Date.now() });
  try {
    expect((await run(pullSetup, { project_id: project }, operator)).steps).toEqual([]);
  } finally {
    deleteServiceConnection(connection);
  }
});

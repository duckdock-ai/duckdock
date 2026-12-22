import './kit/core.js';
import { afterAll, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import '../src/flows/dispatcher.js';
import { createProject, createTask, deleteServiceConnection, getTask, listServiceConnections, setServiceConnection, setTask } from '../src/db.js';
import { pullStep } from '../src/flows/hosting.js';
import { triedRequest } from '../src/flows/serviceStep.js';
import { run, type Actor, type PersonRef } from '../src/platform/command.js';
import { hostCredential } from '../src/services/hostAccess.js';
import { addService } from '../src/services/serviceRegistry.js';
import { makeConnection, serviceConnect, serviceConnections, serviceDelete, serviceList } from '../src/services/serviceCommands.js';
import { git, repository } from './kit/git.js';

const EXECUTABLE = 0o755;
const signed: string[] = [];
const pond = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: (request) => { signed.push(request.headers.get('authorization') ?? ''); return Response.json({ ok: true }); } });
const dropService = addService({ id: 'pond.api', name: 'Pond', popular: false, site: '', fields: [{ key: 'token', secret: true }], auth: { kind: 'headers', headers: { authorization: 'Bearer {token}' } }, test: { method: 'GET', url: `http://127.0.0.1:${pond.port}/me` } });

const person = (id: string, manage: boolean): PersonRef => ({ id, name: id, effects: ['read', 'write', 'destructive'], manage });
const owner: Actor = { kind: 'operator', person: person('person-owner', true) };
const member: Actor = { kind: 'operator', person: person('person-member', false) };
const other: Actor = { kind: 'operator', person: person('person-other', false) };
const connect = (name: string, whose: 'me' | 'shared', actor: Actor) => run(serviceConnect, { service: 'pond.api', name, values: { token: `${name}-secret` }, for: whose }, actor);
const namesFor = async (actor: Actor) => (await run(serviceList, {}, actor)).connections.filter((c) => c.service === 'pond.api').map((c) => `${c.name}:${c.shared ? 'shared' : 'own'}`).sort();

const folders: string[] = [];
const connectionsBefore = new Set(listServiceConnections().map((c) => c.id));
afterAll(async () => {
  for (const made of listServiceConnections()) if (!connectionsBefore.has(made.id)) deleteServiceConnection(made.id);
  dropService(); await pond.stop(true); for (const folder of folders) rmSync(folder, { recursive: true, force: true }); });

test('only someone who may manage makes a shared connection; anyone makes their own', async () => {
  await expect(connect('Member shared', 'shared', member)).rejects.toThrow();
  expect((await connect('Pond of the team', 'shared', owner)).ok).toBe(true);
  expect((await connect('Pond of the owner', 'me', owner)).ok).toBe(true);
  expect((await connect('Pond of the member', 'me', member)).ok).toBe(true);
});

test('each person sees the shared connections and their own, never another person\'s, and so do the agents working for them', async () => {
  expect(await namesFor(owner)).toEqual(['Pond of the owner:own', 'Pond of the team:shared']);
  expect(await namesFor(member)).toEqual(['Pond of the member:own', 'Pond of the team:shared']);
  expect(await namesFor(other)).toEqual(['Pond of the team:shared']);
  const project = createProject({ name: 'Owners', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-owners-')), base_branch: 'main', slots: 1 });
  const task = createTask({ project_id: project.id, title: 'Member work', author: 'person-member' });
  const agent: Actor = { kind: 'agent', name: 'Coder', projectId: project.id, taskId: task.id };
  const lead: Actor = { kind: 'lead', projectId: project.id, behalf: person('person-other', false) };
  const seenBy = async (actor: Actor) => (await run(serviceConnections, {}, actor)).filter((c) => c.service === 'pond.api').map((c) => c.name).sort();
  expect(await seenBy(agent)).toEqual(['Pond of the member', 'Pond of the team']);
  expect(await seenBy(lead)).toEqual(['Pond of the team']);
});

test('a person deletes their own connection, not a shared one and not another person\'s', async () => {
  const listed = (await run(serviceList, {}, owner)).connections;
  const shared = listed.find((c) => c.name === 'Pond of the team')?.id ?? '';
  const owners = listed.find((c) => c.name === 'Pond of the owner')?.id ?? '';
  const mine = (await run(serviceList, {}, member)).connections.find((c) => c.name === 'Pond of the member')?.id ?? '';
  expect(() => run(serviceDelete, { id: shared }, member)).toThrow();
  expect(() => run(serviceDelete, { id: owners }, member)).toThrow();
  run(serviceDelete, { id: mine }, member);
  expect(await namesFor(member)).toEqual(['Pond of the team:shared']);
});

test('a step with the author\'s connection signs with the author\'s own one, then the shared one; a step never names a personal one', async () => {
  const step = (connection: string) => ({ name: 'Ask the pond', settings: { connection, path: '/ping' } });
  await triedRequest({ stage: step('@author:pond.api'), task: null, author: 'person-owner' });
  expect(signed.at(-1)).toBe('Bearer Pond of the owner-secret');
  await triedRequest({ stage: step('@author:pond.api'), task: null, author: 'person-other' });
  expect(signed.at(-1)).toBe('Bearer Pond of the team-secret');
  await expect(triedRequest({ stage: step('Pond of the owner'), task: null, author: 'person-owner' })).rejects.toThrow();
});

const working = (name: string, token: string, by: string) => { const id = makeConnection('github', name, { token }, by); setServiceConnection(id, { ok: 1, checked: Date.now() }); return id; };

test('a code host answers with the task author\'s own connection, then the shared one, and with nothing when neither exists', async () => {
  expect(await hostCredential('github', 'github.com', { author: 'person-member' })).toBeNull();
  working('GitHub · team', 'team-token', '');
  working('GitHub · member', 'member-token', 'person-member');
  working('GitHub · owner', 'owner-token', 'person-owner');
  expect(await hostCredential('github', 'github.com', { author: 'person-member' })).toMatchObject({ user: 'x-access-token', secret: 'member-token' });
  expect(await hostCredential('github', 'github.com', { author: 'person-owner' })).toMatchObject({ secret: 'owner-token' });
  expect(await hostCredential('github', 'github.com', { author: 'person-other' })).toMatchObject({ secret: 'team-token' });
  expect(await hostCredential('github', 'gitlab.com', { author: 'person-member' })).toBeNull();
});

const HOSTING_TOOL = `#!/bin/sh
echo "\${GH_TOKEN:-none}" > "$HOSTING_STATE/gh-token"
case "$1 $2" in
  "--version ") echo "gh stand-in" ;;
  "pr view") exit 1 ;;
  "pr create") echo "refused for token \${GH_TOKEN:-none}" >&2; exit 1 ;;
  *) exit 2 ;;
esac
`;
const PRE_PUSH = `#!/bin/sh
git config --get-urlmatch http.extraheader https://github.com/duck/pond.git > "$HOSTING_STATE/header" || echo none > "$HOSTING_STATE/header"
`;

test('the pull request step gives git and gh the task author\'s access and keeps the key out of what it says', async () => {
  const state = mkdtempSync(join(tmpdir(), 'duckdock-owner-tools-'));
  const remote = mkdtempSync(join(tmpdir(), 'duckdock-owner-remote-'));
  const repo = repository({ 'README.md': 'A pond\n' });
  folders.push(state, remote, repo);
  writeFileSync(join(state, 'gh'), HOSTING_TOOL);
  chmodSync(join(state, 'gh'), EXECUTABLE);
  writeFileSync(join(repo, '.git', 'hooks', 'pre-push'), PRE_PUSH);
  chmodSync(join(repo, '.git', 'hooks', 'pre-push'), EXECUTABLE);
  git(remote, 'init', '-q', '--bare');
  git(repo, 'remote', 'add', 'origin', 'https://github.com/duck/pond.git');
  git(repo, 'remote', 'set-url', '--push', 'origin', remote);
  git(repo, 'checkout', '-q', '-b', 'duckdock/pond');
  writeFileSync(join(repo, 'pond.txt'), 'ducks\n');
  git(repo, 'add', '-A');
  git(repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Pond');
  const path = process.env.PATH;
  process.env.PATH = `${state}${delimiter}${path ?? ''}`;
  process.env.HOSTING_STATE = state;
  try {
    const project = createProject({ name: 'Pond', repo_path: repo, base_branch: 'main', slots: 1 });
    const made = createTask({ project_id: project.id, title: 'Pond work', author: 'person-member' });
    setTask(made.id, { worktree: repo, branch: 'duckdock/pond' }, false);
    const task = getTask(made.id) ?? made;
    const held = await pullStep(task, project, { id: 'pull', name: 'Pull request', agent_id: '', kind: 'pull' });
    expect(readFileSync(join(state, 'header'), 'utf8').trim()).toBe(`Authorization: Basic ${Buffer.from('x-access-token:member-token').toString('base64')}`);
    expect(readFileSync(join(state, 'gh-token'), 'utf8').trim()).toBe('member-token');
    expect(git(remote, 'branch', '--list', 'duckdock/pond')).toContain('duckdock/pond');
    expect(held).toMatchObject({ kind: 'holds' });
    const said = JSON.stringify(held);
    expect(said).toContain('refused for token ***');
    expect(said).not.toContain('member-token');
  } finally {
    process.env.PATH = path;
    delete process.env.HOSTING_STATE;
  }
});

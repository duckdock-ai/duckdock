import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../src/platform/command.js';
import { getAsk, getHereSession, getProject, type HereMode } from '../src/db.js';
import { askAnswer } from '../src/flows/permissionCommands.js';
import { digestOf } from '../src/here/digest.js';
import { hereGet, hereOpen, hereSet, hereStop } from '../src/here/hereCommands.js';
import { hereGuard } from '../src/here/hereGuard.js';
import { askOf, endTurn } from '../src/here/hereState.js';
import { git, repository } from './kit/git.js';
import { until } from './kit/wait.js';
import { GUARD_WAIT_S, optionsFor, turnsOf } from '../src/agents/adapters/claude.js';
import type { RunSpec } from '../src/agents/adapters/types.js';
import { claudeCodeConnection } from './kit/connections.js';

claudeCodeConnection();

const operator = { kind: 'operator' } as const;
const agentActor = { kind: 'agent', name: 'Coder', projectId: 'p', taskId: null } as const;
const ASK_WITHIN_MS = 2000;

async function sessionIn(mode: HereMode) {
  const repo = realpathSync(repository({ 'a.ts': '' }));
  const opened = await run(hereOpen, { folder: repo }, operator);
  run(hereSet, { id: opened.session.id, mode }, operator);
  const session = getHereSession(opened.session.id);
  if (!session) throw new Error('no session');
  const guard = hereGuard({ session, readOnly: false, isolation: undefined, signal: new AbortController().signal, actor: operator, agent: 'Coder' });
  return { repo, session, guard };
}
const shown = (sessionId: string) => until(async () => askOf(sessionId) ?? undefined, ASK_WITHIN_MS, 'a question');
async function asks(sessionId: string, call: unknown, choice: string, note = '') {
  const asked = await shown(sessionId);
  run(askAnswer, { id: asked.id, choice, note }, operator);
  await call;
  return asked;
}

describe('approval modes of a folder session', () => {
  test('reads and read-only commands never ask; edits, other commands and outside tools ask in the ask mode', async () => {
    const { repo, session, guard } = await sessionIn('ask');
    expect(await guard('Read', { file_path: join(repo, 'a.ts') }, true)).toEqual({ allow: true });
    expect(await guard('mcp__duckdock__memory_search', {}, true)).toEqual({ allow: true });
    expect(await guard('Bash', { command: 'ls -la && git status' }, true)).toEqual({ allow: true });
    expect((await asks(session.id, guard('Edit', { file_path: join(repo, 'a.ts') }, true), 'once')).kind).toBe('edit');
    expect((await asks(session.id, guard('Bash', { command: 'touch b.ts' }, true), 'once')).kind).toBe('command');
    expect((await asks(session.id, guard('mcp__github__create_issue', {}, true), 'once')).kind).toBe('tool');
  });

  test('allow edits lets edits through and still asks for commands; allow all asks nothing in the folder', async () => {
    const edits = await sessionIn('edits');
    expect(await edits.guard('Write', { file_path: join(edits.repo, 'a.ts') }, true)).toEqual({ allow: true });
    expect((await asks(edits.session.id, edits.guard('Bash', { command: 'rm -rf build' }, true), 'refuse')).subject).toBe('rm -rf build');
    const all = await sessionIn('all');
    expect(await all.guard('Bash', { command: 'rm -rf build' }, true)).toEqual({ allow: true });
  });

  test('always for a command lets the same command prefix run later, not every use of its program', async () => {
    const { session, guard } = await sessionIn('ask');
    const asked = await asks(session.id, guard('Bash', { command: 'bun test src' }, true), 'always');
    expect(asked.patterns).toEqual(['bun test *']);
    expect(await guard('Bash', { command: 'bun test --watch' }, true)).toEqual({ allow: true });
    const mixed = guard('Bash', { command: 'bun test; bun run deploy' }, true);
    expect((await asks(session.id, mixed, 'refuse')).subject).toBe('bun test; bun run deploy');
  });
});

describe('a folder session handed to a task', () => {
  test('the digest names the requests, the edited files and the last answer; the title is the asked text', () => {
    const step = (name: string, path: string, ok: boolean) => ({ role: 'step', text: name, detail: JSON.stringify({ name, input: { file_path: path }, ok, output: '' }) });
    const lines = [
      { role: 'user', text: 'add a sum function', detail: '' }, step('Edit', '/w/src/sum.ts', true), step('Write', '/w/src/broken.ts', false),
      step('Read', '/w/src/a.ts', true), { role: 'agent', text: 'Added sum with a test.', detail: '' }, { role: 'user', text: 'now cover negatives', detail: '' },
    ];
    const asked = digestOf(lines, '/w', 'write the docs for sum');
    expect(asked.title).toBe('write the docs for sum');
    expect(asked.description).toContain('- add a sum function');
    expect(asked.description).toContain('- src/sum.ts');
    expect(asked.description).not.toContain('broken.ts');
    expect(asked.description).toContain('Added sum with a test.');
    expect(digestOf(lines, '/w', '').title).toBe('now cover negatives');
  });
});

describe('binding a session to a folder', () => {
  test('a folder inside a git repository gets one project for the repository, and continue finds the last session', async () => {
    const repo = realpathSync(repository({ 'a.ts': 'export const a = 1;\n' }));
    mkdirSync(join(repo, 'src'));
    mkdirSync(join(repo, 'docs'));
    const first = await run(hereOpen, { folder: join(repo, 'src') }, operator);
    expect(getProject(first.session.project_id)?.repo_path).toBe(repo);
    expect(first.session.folder).toBe(join(repo, 'src'));
    const second = await run(hereOpen, { folder: join(repo, 'docs') }, operator);
    expect(second.session.project_id).toBe(first.session.project_id);
    expect((await run(hereOpen, { folder: join(repo, 'src'), continue: true }, operator)).session.id).toBe(first.session.id);
    expect((await run(hereOpen, { folder: join(repo, 'src') }, operator)).session.id).not.toBe(first.session.id);
  });

  test('a plain folder becomes a project of its own; a missing folder and an agent are refused', async () => {
    const plain = realpathSync(mkdtempSync(join(tmpdir(), 'duckdock-plain-')));
    const opened = await run(hereOpen, { folder: plain }, operator);
    expect(getProject(opened.session.project_id)?.repo_path).toBe(plain);
    expect(run(hereOpen, { folder: join(plain, 'missing') }, operator)).rejects.toThrow();
    expect(() => run(hereGet, { id: opened.session.id }, agentActor)).toThrow();
  });

  test('the mode, runtime and model change for the next turn; a new runtime forgets the conversation', async () => {
    const repo = realpathSync(repository({ 'a.ts': '' }));
    const opened = await run(hereOpen, { folder: repo }, operator);
    const set = run(hereSet, { id: opened.session.id, mode: 'edits', runtime: 'duckdock', model: 'qwen3:1.7b' }, operator);
    expect(set.session).toMatchObject({ mode: 'edits', runtime: 'duckdock', model: 'qwen3:1.7b' });
    expect(getHereSession(opened.session.id)?.session_id).toBeNull();
    expect(() => run(hereSet, { id: opened.session.id, runtime: 'nope' }, operator)).toThrow();
  });
});

describe('the guard of a folder session', () => {
  test('an edit waits for the person; always lets the next edit through; outside the folder is refused without asking', async () => {
    const repo = realpathSync(repository({ 'a.ts': 'export const a = 1;\n' }));
    git(repo, 'status');
    const opened = await run(hereOpen, { folder: repo }, operator);
    const session = getHereSession(opened.session.id);
    if (!session) throw new Error('no session');
    const abort = new AbortController();
    const guard = hereGuard({ session, readOnly: false, isolation: undefined, signal: abort.signal, actor: operator, agent: 'Coder' });
    expect(await guard('Write', { file_path: '/etc/passwd' }, true)).toMatchObject({ allow: false });
    const pending = guard('Edit', { file_path: join(repo, 'a.ts') }, true);
    const asked = await until(async () => askOf(session.id) ?? undefined, ASK_WITHIN_MS, 'the edit question');
    expect(asked.kind).toBe('edit');
    run(askAnswer, { id: asked.id, choice: 'session' }, operator);
    expect(await pending).toEqual({ allow: true });
    expect(await guard('Edit', { file_path: join(repo, 'a.ts') }, true)).toEqual({ allow: true });
    const command = guard('Bash', { command: 'touch c.ts' }, true);
    const second = await until(async () => askOf(session.id) ?? undefined, ASK_WITHIN_MS, 'the command question');
    run(askAnswer, { id: second.id, choice: 'refuse', note: 'not now' }, operator);
    expect(await command).toMatchObject({ allow: false, reason: expect.stringContaining('not now') });
    expect(run(hereStop, { id: session.id }, operator)).toEqual({ stopped: false, returned: [] });
  });

  test('calls that ask together are asked one after another, and the answer goes to the one shown', async () => {
    const repo = realpathSync(repository({ 'a.ts': '' }));
    const opened = await run(hereOpen, { folder: repo }, operator);
    const session = getHereSession(opened.session.id);
    if (!session) throw new Error('no session');
    const guard = hereGuard({ session, readOnly: false, isolation: undefined, signal: new AbortController().signal, actor: operator, agent: 'Coder' });
    const first = guard('Bash', { command: 'touch one' }, true);
    const second = guard('Bash', { command: 'touch two' }, true);
    const shownFirst = await until(async () => askOf(session.id) ?? undefined, ASK_WITHIN_MS, 'the first question');
    expect(shownFirst.subject).toBe('touch one');
    run(askAnswer, { id: shownFirst.id, choice: 'refuse' }, operator);
    expect(askOf(session.id)?.subject).toBe('touch two');
    run(askAnswer, { id: askOf(session.id)?.id ?? '', choice: 'once' }, operator);
    expect([await first, await second].map((v) => v.allow)).toEqual([false, true]);
  });

  test('a question left when the turn ends stays open for the person', async () => {
    const { session, guard } = await sessionIn('ask');
    const parked = guard('Bash', { command: 'touch later' }, true);
    const asked = await until(async () => askOf(session.id) ?? undefined, ASK_WITHIN_MS, 'the question');
    endTurn(session.id);
    expect(await parked).toMatchObject({ allow: false });
    expect(askOf(session.id)?.id).toBe(asked.id);
    expect(getAsk(asked.id)?.status).toBe('open');
  });
});

describe('the guard hook of Claude Code', () => {
  test('waits for a person only in a session that asks one, and blocks on failure in every session', () => {
    const spec: RunSpec = { cwd: tmpdir(), prompt: '', systemPrompt: '', model: '', maxTurns: 1, sessionId: null, abort: new AbortController(), env: {}, tools: {}, guard: () => ({ allow: true }) };
    const hookOf = (one: RunSpec) => optionsFor(one, turnsOf()).hooks?.PreToolUse?.[0];
    expect(hookOf(spec)?.timeout).toBeUndefined();
    expect(hookOf(spec)?.onFailure).toBe('block');
    expect(hookOf({ ...spec, asksPerson: true })).toMatchObject({ timeout: GUARD_WAIT_S, onFailure: 'block' });
  });
});

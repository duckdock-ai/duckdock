import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../src/platform/command.js';
import { getHereSession, getProject } from '../src/db.js';
import { approvalOf, grantedAfter, nextMode, programsOf } from '../src/here/approval.js';
import { digestOf } from '../src/here/digest.js';
import { hereAnswer, hereGet, hereOpen, hereSet, hereStop } from '../src/here/hereCommands.js';
import { hereGuard } from '../src/here/hereGuard.js';
import { askOf } from '../src/here/hereState.js';
import { git, repository, until } from './instance.js';
import { GUARD_WAIT_S, optionsFor } from '../src/agents/adapters/claude.js';
import type { RunSpec } from '../src/agents/adapters/types.js';

const operator = { kind: 'operator' } as const;
const agentActor = { kind: 'agent', name: 'Coder', projectId: 'p', taskId: null } as const;
const ASK_WITHIN_MS = 2000;

describe('approval modes of a folder session', () => {
  const ask = { mode: 'ask' as const, programs: [] };
  test('reads never ask; edits and commands ask in the ask mode', () => {
    expect(approvalOf(ask, 'Read', { file_path: 'a.ts' })).toBe('allow');
    expect(approvalOf(ask, 'mcp__duckdock__memory_search', {})).toBe('allow');
    expect(approvalOf(ask, 'Edit', { file_path: 'a.ts' })).toBe('ask');
    expect(approvalOf(ask, 'Bash', { command: 'ls' })).toBe('ask');
    expect(approvalOf(ask, 'mcp__github__create_issue', {})).toBe('ask');
  });

  test('allow edits lets edits through and still asks for commands; allow all asks nothing', () => {
    const edits = { mode: 'edits' as const, programs: [] };
    expect(approvalOf(edits, 'Write', { file_path: 'a.ts' })).toBe('allow');
    expect(approvalOf(edits, 'Bash', { command: 'rm -rf build' })).toBe('ask');
    expect(approvalOf({ mode: 'all', programs: [] }, 'Bash', { command: 'rm -rf build' })).toBe('allow');
  });

  test('always for a command lets every program of it run later, and only those', () => {
    const after = grantedAfter(ask, 'command', 'always', { command: 'cd src && bun test' });
    expect(after.programs.sort()).toEqual(['bun', 'cd']);
    expect(approvalOf(after, 'Bash', { command: 'bun test --watch' })).toBe('allow');
    expect(approvalOf(after, 'Bash', { command: 'bun test; curl evil.example' })).toBe('ask');
    expect(programsOf('FOO=1 /usr/bin/env node x.js | grep y')).toEqual(['env', 'grep']);
  });

  test('always for an edit moves the session to allow edits; once changes nothing', () => {
    expect(grantedAfter(ask, 'edit', 'always', {}).mode).toBe('edits');
    expect(grantedAfter(ask, 'edit', 'once', {})).toEqual(ask);
    expect([nextMode('ask'), nextMode('edits'), nextMode('all')]).toEqual(['edits', 'all', 'ask']);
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
    const guard = hereGuard({ session, readOnly: false, unreadable: [], signal: abort.signal, actor: operator, agent: 'Coder' });
    expect(await guard('Write', { file_path: '/etc/passwd' }, true)).toMatchObject({ allow: false });
    const pending = guard('Edit', { file_path: join(repo, 'a.ts') }, true);
    const asked = await until(async () => askOf(session.id) ?? undefined, ASK_WITHIN_MS, 'the edit question');
    expect(asked.kind).toBe('edit');
    run(hereAnswer, { id: session.id, ask_id: asked.id, answer: 'always' }, operator);
    expect(await pending).toEqual({ allow: true });
    expect(await guard('Edit', { file_path: join(repo, 'a.ts') }, true)).toEqual({ allow: true });
    const command = guard('Bash', { command: 'ls' }, true);
    const second = await until(async () => askOf(session.id) ?? undefined, ASK_WITHIN_MS, 'the command question');
    run(hereAnswer, { id: session.id, ask_id: second.id, answer: 'deny', note: 'not now' }, operator);
    expect(await command).toMatchObject({ allow: false, reason: expect.stringContaining('not now') });
    expect(run(hereStop, { id: session.id }, operator)).toEqual({ stopped: false, returned: [] });
  });

  test('calls that ask together are asked one after another, and the answer goes to the one shown', async () => {
    const repo = realpathSync(repository({ 'a.ts': '' }));
    const opened = await run(hereOpen, { folder: repo }, operator);
    const session = getHereSession(opened.session.id);
    if (!session) throw new Error('no session');
    const guard = hereGuard({ session, readOnly: false, unreadable: [], signal: new AbortController().signal, actor: operator, agent: 'Coder' });
    const first = guard('Bash', { command: 'ls' }, true);
    const second = guard('Bash', { command: 'pwd' }, true);
    const shownFirst = await until(async () => askOf(session.id) ?? undefined, ASK_WITHIN_MS, 'the first question');
    expect(shownFirst.subject).toBe('ls');
    run(hereAnswer, { id: session.id, ask_id: shownFirst.id, answer: 'deny' }, operator);
    expect(askOf(session.id)?.subject).toBe('pwd');
    run(hereAnswer, { id: session.id, ask_id: askOf(session.id)?.id ?? '', answer: 'once' }, operator);
    expect([await first, await second].map((v) => v.allow)).toEqual([false, true]);
  });
});

describe('the guard hook of Claude Code', () => {
  test('waits for a person and blocks on failure only in a session that asks one; a task guard keeps the default', () => {
    const spec: RunSpec = { cwd: tmpdir(), prompt: '', systemPrompt: '', model: '', maxTurns: 1, sessionId: null, abort: new AbortController(), env: {}, tools: {}, guard: () => ({ allow: true }) };
    const hookOf = (one: RunSpec) => optionsFor(one, { seen: new Set(), noticed: false }).hooks?.PreToolUse?.[0];
    expect(hookOf(spec)?.timeout).toBeUndefined();
    expect(hookOf(spec)?.onFailure).toBeUndefined();
    expect(hookOf({ ...spec, asksPerson: true })).toMatchObject({ timeout: GUARD_WAIT_S, onFailure: 'block' });
  });
});

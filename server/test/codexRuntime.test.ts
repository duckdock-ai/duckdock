import { afterAll, expect, test } from 'bun:test';
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { argsFor, codex } from '../src/agents/adapters/codex.js';
import { hookHash } from '../src/agents/adapters/codexHooks.js';
import { contractRefusal } from '../src/agents/adapters/contract.js';
import { sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';
import type { AgentEvent, GuardVerdict, RunSpec } from '../src/agents/adapters/types.js';
import { isolationOf } from '../src/flows/policy.js';

const EXECUTABLE = 0o755;
const bin = mkdtempSync(join(tmpdir(), 'duckdock-fake-codex-'));
const copy = mkdtempSync(join(tmpdir(), 'duckdock-codex-copy-'));
const home = mkdtempSync(join(tmpdir(), 'duckdock-codex-home-'));
const scratch = mkdtempSync(join(tmpdir(), 'duckdock-codex-scratch-'));
copyFileSync(join(import.meta.dir, 'kit', 'fixtures', 'fake-codex'), join(bin, 'codex'));
chmodSync(join(bin, 'codex'), EXECUTABLE);
afterAll(() => { for (const folder of [bin, copy, home, scratch]) rmSync(folder, { recursive: true, force: true }); });

const PLAIN_CALL = { tool: 'Bash', input: { command: 'echo hi' }, item: 'command_execution' };
const PUSH_CALL = { tool: 'Bash', input: { command: 'git push origin main' }, item: 'command_execution' };

function specOf(plan: object[], more: Partial<RunSpec> = {}, env: Record<string, string> = {}) {
  const asked: string[] = [];
  const guard = (tool: string, input: Record<string, unknown>): GuardVerdict => {
    asked.push(`${tool} ${String(input.command ?? input.host ?? '')}`);
    return String(input.command ?? '').includes('git push') ? { allow: false, reason: 'pushing is not allowed' } : { allow: true };
  };
  const spec: RunSpec = {
    cwd: copy, prompt: 'go', systemPrompt: '', model: '', maxTurns: 10, sessionId: null, abort: new AbortController(), tools: {}, guard,
    env: { PATH: `${bin}:${process.env.PATH ?? ''}`, CODEX_HOME: home, FAKE_CODEX_PLAN: JSON.stringify(plan), ...env }, ...more,
  };
  return { spec, asked };
}

async function eventsOf(spec: RunSpec): Promise<AgentEvent[]> {
  const all: AgentEvent[] = [];
  for await (const ev of codex.start(spec)) all.push(ev);
  return all;
}
const finishedOf = (events: AgentEvent[]) => events.find((ev) => ev.type === 'finished');

test('the trust hash of DuckDock\'s own hook matches the hashes the runtime publishes in its own tests', () => {
  const handler = { type: 'command', command: 'python3 -I -S ${PLUGIN_ROOT}/hooks/pre_tool_use_hook.py', timeout: 600, async: false };
  expect(hookHash('pre_tool_use', '^Bash$', handler)).toBe('sha256:c9ee1aca1b5d8c72b99df6571c87d61350b09f7f4594ae30e7250a2027e9d76b');
  expect(hookHash('post_tool_use', '^Bash$', handler)).toBe('sha256:9eef43ad6f26b1f9b94f318a50445f8bb62c363da08152a2966b73d308bf42ba');
});

test('Codex gets a blocking guard hook and no approval prompts; inside DuckDock\'s sandbox its own sandbox and hosted search are off', () => {
  const { spec } = specOf([]);
  const open = argsFor(spec, [], '{ hook }').join(' ');
  expect(open).toContain('sandbox_mode="workspace-write"');
  expect(open).toContain('approval_policy="never"');
  expect(open).toContain('hooks={ hook }');
  const boxed = argsFor({ ...spec, isolation: { write: [scratch], denyWrite: [copy], denyRead: [], read: [copy], local: { any: false, ports: [], never: [], sockets: [] } } }, [], '{ hook }').join(' ');
  expect(boxed).toContain('sandbox_mode="danger-full-access"');
  expect(boxed).toContain('web_search="disabled"');
});

test('a resumed Codex session is started with the same sandbox, approvals and hook as a new one', () => {
  const { spec } = specOf([]);
  const box = { write: [scratch], denyWrite: [copy], denyRead: [], read: [copy], local: { any: false, ports: [], never: [], sockets: [] } };
  const settingsOf = (args: string[]) => args.filter((_, i) => args[i - 1] === '-c');
  for (const shape of [spec, { ...spec, readsOnly: true }, { ...spec, isolation: box }]) {
    const fresh = argsFor(shape, [], '{ hook }');
    const resumed = argsFor({ ...shape, sessionId: 'thread-1' }, [], '{ hook }');
    expect(resumed.slice(0, 3)).toEqual(['exec', 'resume', 'thread-1']);
    expect(settingsOf(resumed)).toEqual(settingsOf(fresh));
  }
  expect(settingsOf(argsFor({ ...spec, readsOnly: true, sessionId: 'thread-1' }, [], '{ hook }'))).toContain('sandbox_mode="read-only"');
});

test('every Codex call passes the run guard, a refusal reaches Codex, and the tokens come from its events', async () => {
  const { spec, asked } = specOf([PLAIN_CALL, PUSH_CALL]);
  const events = await eventsOf(spec);
  expect(asked).toEqual(['Bash echo hi', 'Bash git push origin main']);
  const results = events.flatMap((ev) => (ev.type === 'tool_result' ? [ev] : []));
  expect(results.map((r) => r.ok)).toEqual([true, false]);
  expect(results[1]?.text).toContain('pushing is not allowed');
  const pulses = events.flatMap((ev) => (ev.type === 'pulse' ? [ev.pulse] : []));
  expect(pulses.at(-1)).toMatchObject({ input: 1200, cacheRead: 1000, tokens: 80 });
  expect(finishedOf(events)).toEqual({ type: 'finished', ok: true });
});

test('a call that ran without passing the guard stops the run', async () => {
  const { spec } = specOf([PLAIN_CALL], {}, { FAKE_CODEX_HOOKS: 'skip' });
  const finished = finishedOf(await eventsOf(spec));
  expect(finished).toMatchObject({ ok: false });
  expect(finished?.type === 'finished' ? finished.error : '').toContain('without passing');
});

test('the turn limit stops Codex as out of turns', async () => {
  const { spec, asked } = specOf([PLAIN_CALL, PLAIN_CALL, PLAIN_CALL], { maxTurns: 2 });
  const finished = finishedOf(await eventsOf(spec));
  expect(asked).toHaveLength(2);
  expect(finished).toMatchObject({ ok: false, outOfTurns: true });
});

test.if(sandboxReady())('a read-only Codex run works inside DuckDock\'s sandbox and cannot write the working copy', async () => {
  const isolation = isolationOf({ worktree: copy, repo: copy, home: join(scratch, 'data'), scratch, readOnly: true, user: join(scratch, 'person'), runtime: [home, bin], branch: null, local: { any: false, ports: [], never: [], sockets: [] } });
  const { spec, asked } = specOf([{ ...PLAIN_CALL, touch: 'note.txt' }], { isolation });
  const events = await eventsOf(spec);
  expect(finishedOf(events)).toEqual({ type: 'finished', ok: true });
  expect(asked).toEqual(['Bash echo hi']);
  expect(events.find((ev) => ev.type === 'tool_result')).toMatchObject({ ok: true });
  expect(events.find((ev) => ev.type === 'tool_result')?.text).toStartWith('blocked: E');
  expect(existsSync(join(copy, 'note.txt'))).toBe(false);
});

test('a step whose needs the runtime cannot meet is refused with what is missing', () => {
  const partial = { label: 'Partial', meets: (need: string) => need !== 'hosts' };
  expect(contractRefusal(partial, ['guard', 'hosts'])).toContain('Partial');
  expect(contractRefusal(partial, ['guard', 'turnLimit'])).toBeNull();
});

test('Codex starts through the place and still finishes', async () => {
  const wrapper = join(scratch, 'through');
  const log = join(scratch, 'through.log');
  writeFileSync(wrapper, `#!/bin/sh\necho "$1" >> '${log}'\nexec "$@"\n`);
  chmodSync(wrapper, EXECUTABLE);
  const { spec } = specOf([]);
  const events = await eventsOf({ ...spec, at: { here: false, confines: false, env: {}, reverse: async () => undefined, through: (program) => ({ file: wrapper, args: [program.file, ...program.args] }) } });
  expect(finishedOf(events)).toMatchObject({ ok: true });
  expect(readFileSync(log, 'utf8').trim()).toBe(join(bin, 'codex'));
});

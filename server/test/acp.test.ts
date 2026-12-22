import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { z } from 'zod';
import { scriptedModel, type ScriptedModel } from './kit/model.js';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const TEST_WITHIN_MS = 120_000;
const WAIT_MS = 60_000;
const CLI = join(import.meta.dir, '..', '..', 'cli', 'src', 'index.ts');
const SAID = 'Hello from the scripted agent.';
const MADE = 'made.txt';
const METHOD_NOT_FOUND = -32601;
const idShape = z.object({ id: z.string() });
const agentsShape = z.object({ agents: z.array(z.object({ id: z.string(), name: z.string() })) });
const updateShape = z.object({ params: z.object({ sessionId: z.string(), update: z.object({ sessionUpdate: z.string(), toolCallId: z.string().optional(), status: z.string().optional(), kind: z.string().optional(), content: z.unknown().optional() }).passthrough() }) });
const permissionShape = z.object({ id: z.union([z.string(), z.number()]), params: z.object({ sessionId: z.string(), toolCall: z.object({ toolCallId: z.string(), title: z.string() }), options: z.array(z.object({ optionId: z.string(), name: z.string(), kind: z.string() })) }) });

let dock: Instance;
let model: ScriptedModel;
const repos: string[] = [];

beforeAll(async () => {
  model = scriptedModel([
    { text: 'OK' },
    { text: SAID },
    { calls: [{ id: 'c1', name: 'Bash', args: JSON.stringify({ command: `touch ${MADE}` }) }] },
    { text: 'Made it.' },
    { hold: true },
  ]);
  dock = await startInstance();
  const connection = await dock.call('connection.create', { name: 'Scripted', runtime: 'duckdock', auth: 'endpoint', base_url: model.url, models: 'm' }, idShape);
  await dock.call('connection.check', { id: connection.id }, z.unknown());
  const coder = (await dock.get('/api/state', agentsShape)).agents.find((one) => one.name === 'Coder');
  await dock.call('agent.update', { id: coder?.id ?? '', runtime: 'duckdock', model: 'm', connection_id: connection.id }, z.unknown());
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); model.stop(); for (const repo of repos) rmSync(repo, { recursive: true, force: true }); });

interface Editor { received: Record<string, unknown>[]; send: (message: object) => void; answerTo: (id: number) => Promise<Record<string, unknown>>; child: ChildProcessWithoutNullStreams }
function editor(): Editor {
  const child = spawn(process.execPath, [CLI, 'acp'], { env: { ...process.env, DUCKDOCK_HOME: dock.home, DUCKDOCK_PORT: new URL(dock.url).port }, stdio: ['pipe', 'pipe', 'pipe'] });
  const received: Record<string, unknown>[] = [];
  createInterface({ input: child.stdout }).on('line', (line) => { received.push(z.record(z.string(), z.unknown()).parse(JSON.parse(line))); });
  const send = (message: object) => { child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`); };
  const answerTo = (id: number) => until(async () => received.find((one) => one.id === id && !('method' in one)), WAIT_MS, `the answer to ${id}`);
  return { received, send, answerTo, child };
}

async function opened(one: Editor) {
  one.send({ id: 1, method: 'initialize', params: { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } } });
  expect(await one.answerTo(1)).toMatchObject({ result: { protocolVersion: 1, agentCapabilities: { loadSession: false }, agentInfo: { name: 'duckdock' }, authMethods: [] } });
  const repo = realpathSync(repository({ 'a.txt': 'a' }));
  repos.push(repo);
  one.send({ id: 2, method: 'session/new', params: { cwd: repo, mcpServers: [] } });
  return { repo, sessionId: z.object({ result: z.object({ sessionId: z.string() }) }).parse(await one.answerTo(2)).result.sessionId };
}
const updatesBefore = (one: Editor, id: number) => one.received.slice(0, one.received.findIndex((m) => m.id === id && !('method' in m))).filter((m) => m.method === 'session/update').map((m) => updateShape.parse(m).params);

describe('the Agent Client Protocol over stdio', () => {
  test('an editor opens a session in a folder and gets the answer streamed before the turn ends; loading is refused', async () => {
    const one = editor();
    try {
      const { sessionId } = await opened(one);
      one.send({ id: 3, method: 'session/prompt', params: { sessionId, prompt: [{ type: 'text', text: 'Say hello' }] } });
      expect(await one.answerTo(3)).toMatchObject({ result: { stopReason: 'end_turn' } });
      const updates = updatesBefore(one, 3);
      expect(updates.every((u) => u.sessionId === sessionId)).toBe(true);
      expect(JSON.stringify(updates.filter((u) => u.update.sessionUpdate === 'agent_message_chunk'))).toContain(SAID);
      one.send({ id: 4, method: 'session/load', params: { sessionId, cwd: '/', mcpServers: [] } });
      expect(await one.answerTo(4)).toMatchObject({ error: { code: METHOD_NOT_FOUND } });
    } finally { one.child.kill(); }
  }, TEST_WITHIN_MS);

  test('a command the agent wants is asked of the editor, runs once allowed, and shows as a tool call that completes', async () => {
    const one = editor();
    try {
      const { repo, sessionId } = await opened(one);
      one.send({ id: 5, method: 'session/prompt', params: { sessionId, prompt: [{ type: 'text', text: 'Make the file' }] } });
      const asked = permissionShape.parse(await until(async () => one.received.find((m) => m.method === 'session/request_permission'), WAIT_MS, 'the permission request'));
      expect(asked.params.sessionId).toBe(sessionId);
      expect(asked.params.toolCall.title).toContain(MADE);
      const running = one.received.filter((m) => m.method === 'session/update').map((m) => updateShape.parse(m).params.update).find((u) => u.sessionUpdate === 'tool_call');
      expect(asked.params.toolCall.toolCallId).toBe(running?.toolCallId ?? '');
      const once = asked.params.options.find((o) => o.kind === 'allow_once');
      expect(asked.params.options.map((o) => o.kind)).toEqual(expect.arrayContaining(['allow_once', 'reject_once']));
      one.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: asked.id, result: { outcome: { outcome: 'selected', optionId: once?.optionId } } })}\n`);
      expect(await one.answerTo(5)).toMatchObject({ result: { stopReason: 'end_turn' } });
      expect(existsSync(join(repo, MADE))).toBe(true);
      const calls = updatesBefore(one, 5).filter((u) => u.update.sessionUpdate === 'tool_call' || u.update.sessionUpdate === 'tool_call_update');
      expect(calls.some((u) => u.update.kind === 'execute')).toBe(true);
      expect(calls.some((u) => u.update.status === 'completed')).toBe(true);
    } finally { one.child.kill(); }
  }, TEST_WITHIN_MS);

  test('a cancelled turn ends with the cancelled stop reason', async () => {
    const one = editor();
    try {
      const { sessionId } = await opened(one);
      const before = model.requests.length;
      one.send({ id: 6, method: 'session/prompt', params: { sessionId, prompt: [{ type: 'text', text: 'Think for a long time' }] } });
      await model.arrived(before + 1);
      one.send({ method: 'session/cancel', params: { sessionId } });
      expect(await one.answerTo(6)).toMatchObject({ result: { stopReason: 'cancelled' } });
    } finally { one.child.kill(); }
  }, TEST_WITHIN_MS);
});

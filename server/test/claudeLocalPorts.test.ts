import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, realpathSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { platform } from 'node:os';
import { join } from 'node:path';
import { claudeCode, optionsFor, turnsOf } from '../src/agents/adapters/claude.js';
import type { AgentEvent, RunSpec } from '../src/agents/adapters/types.js';
import { guard, isolationOf, localReachOf } from '../src/flows/policy.js';
import { fakeModel, type Reply } from './kit/model.js';
import { scratch as scratchFolder } from './kit/temp.js';

const RUN_WITHIN_MS = 120_000;
const root = realpathSync(scratchFolder('claude-ports'));
const work = join(root, 'work');
const scratch = join(root, 'scratch');
const user = join(root, 'home');
const data = join(root, 'data');
for (const folder of [work, scratch, user, data]) mkdirSync(folder, { recursive: true });

const servers: Server[] = [];
async function serving(text: string): Promise<number> {
  const server = createServer((_req, res) => res.end(text));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  servers.push(server);
  const address = server.address();
  return typeof address === 'object' && address ? address.port : 0;
}

let ownPort = 0;
let listedPort = 0;
const askedBefore = process.env.DUCKDOCK_PORT;
beforeAll(async () => {
  ownPort = await serving('duckdock itself');
  listedPort = await serving('the listed service');
  process.env.DUCKDOCK_PORT = String(ownPort);
});
afterAll(() => {
  for (const server of servers) server.close();
  if (askedBefore === undefined) delete process.env.DUCKDOCK_PORT; else process.env.DUCKDOCK_PORT = askedBefore;
  rmSync(root, { recursive: true, force: true });
});

const hostsOf = () => [`localhost:${listedPort}`];
const isolationNow = () => isolationOf({ worktree: work, repo: work, home: data, scratch, readOnly: false, user, runtime: [], branch: null, local: localReachOf(hostsOf()) });
const specOf = (env: Record<string, string>): RunSpec => ({
  cwd: work, prompt: 'Reach both ports.', systemPrompt: '', model: 'claude-test', maxTurns: 3, sessionId: null, abort: new AbortController(),
  env: { ...env, HOME: user, TMPDIR: scratch }, tools: {}, isolation: isolationNow(),
  guard: (tool, input) => guard({ cwd: work, readOnly: false, hosts: hostsOf() }, tool, input),
});

test('one local port on the list never opens every local port to Claude Code', () => {
  const network = optionsFor(specOf({}), turnsOf()).sandbox?.network;
  expect(network?.allowLocalBinding).not.toBe(true);
});

const sse = (events: { event: string; data: unknown }[]) => new Response(events.map((e) => `event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
const USAGE = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const start = { event: 'message_start', data: { type: 'message_start', message: { id: 'msg', type: 'message', role: 'assistant', model: 'claude-test', content: [], stop_reason: null, stop_sequence: null, usage: USAGE } } };
const ending = (reason: string) => [{ event: 'message_delta', data: { type: 'message_delta', delta: { stop_reason: reason, stop_sequence: null }, usage: { output_tokens: 1 } } }, { event: 'message_stop', data: { type: 'message_stop' } }];
const bashCall = (command: string) => sse([
  start,
  { event: 'content_block_start', data: { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_ports', name: 'Bash', input: {} } } },
  { event: 'content_block_delta', data: { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ command, description: 'reach the ports' }) } } },
  { event: 'content_block_stop', data: { type: 'content_block_stop', index: 0 } },
  ...ending('tool_use'),
]);
const done = sse([
  start,
  { event: 'content_block_start', data: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } },
  { event: 'content_block_delta', data: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'done' } } },
  { event: 'content_block_stop', data: { type: 'content_block_stop', index: 0 } },
  ...ending('end_turn'),
]);

const scripted = (command: () => string): Reply => {
  let called = false;
  return (request) => {
    if (!new URL(request.url).pathname.endsWith('/messages')) return Response.json({ input_tokens: 1 });
    if (called) return done;
    called = true;
    return bashCall(command());
  };
};

describe.skipIf(platform() !== 'darwin')('a Claude Code agent in its real sandbox', () => {
  test('never reaches DuckDock\'s own port, even when the project lists another local port', async () => {
    const reach = (port: number) => `curl -s -m 5 http://127.0.0.1:${port}/ || echo refused-${port}`;
    const model = fakeModel([], scripted(() => `${reach(listedPort)}; echo; ${reach(ownPort)}`));
    try {
      const events: AgentEvent[] = [];
      for await (const event of claudeCode.start(specOf({ ANTHROPIC_BASE_URL: model.url, ANTHROPIC_API_KEY: 'test-key', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }))) events.push(event);
      const seen = events.flatMap((event) => (event.type === 'tool_result' ? [event.text] : [])).join('\n');
      expect(seen).toContain(`refused-${ownPort}`);
      expect(seen).not.toContain('duckdock itself');
    } finally { model.stop(); }
  }, RUN_WITHIN_MS);
});

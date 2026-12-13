import { expect, test } from 'bun:test';
import { createConnection, deleteConnection, getConnection } from '../src/db.js';
import { connectionFor, runtimesOf, seal } from '../src/agents/connections.js';
import { duckdock } from '../src/agents/adapters/duckdock/runtime.js';
import { runtimes } from '../src/agents/adapters/index.js';
import type { AgentEvent, RunSpec } from '../src/agents/adapters/types.js';
import { m } from '../src/platform/i18n.js';

function made(fields: Parameters<typeof createConnection>[0]) {
  const id = createConnection(fields).id;
  const connection = getConnection(id);
  if (!connection) throw new Error('not saved');
  return connection;
}

test('a duckdock agent can use any connection the direct SDKs reach, and never a subscription', () => {
  const subscription = made({ name: 'sub', runtime: 'claude-code', auth: 'local' });
  const token = made({ name: 'token', runtime: 'claude-code', auth: 'token', secret: seal('t') });
  const ollama = made({ name: 'ollama', runtime: 'claude-code', auth: 'endpoint', base_url: 'http://localhost:11434', models: 'qwen3' });
  const openai = made({ name: 'openai', runtime: 'codex', auth: 'api_key', secret: seal('k') });
  try {
    expect(runtimes.duckdock).toBe(duckdock);
    expect(runtimesOf(subscription)).toEqual(['claude-code']);
    expect(runtimesOf(token)).toEqual(['claude-code']);
    expect(runtimesOf(ollama)).toEqual(['claude-code', 'duckdock']);
    expect(runtimesOf(openai)).toEqual(['codex', 'duckdock']);
    expect(connectionFor({ runtime: 'duckdock', connection_id: null })?.id).toBe(ollama.id);
    expect(connectionFor({ runtime: 'duckdock', connection_id: openai.id })?.id).toBe(openai.id);
  } finally {
    for (const c of [subscription, token, ollama, openai]) deleteConnection(c.id);
  }
});

test('the runtime refuses a connection it cannot reach, with the reason', async () => {
  const subscription = made({ name: 'sub', runtime: 'claude-code', auth: 'local' });
  const spec: RunSpec = { cwd: '/tmp', prompt: 'hi', systemPrompt: '', model: '', maxTurns: 1, sessionId: null, abort: new AbortController(), env: {}, tools: {}, guard: () => ({ allow: true }), connectionId: subscription.id };
  const events: AgentEvent[] = [];
  try { for await (const ev of duckdock.start(spec)) events.push(ev); }
  finally { deleteConnection(subscription.id); }
  expect(events).toEqual([{ type: 'finished', ok: false, error: m().needsDirectApi }]);
});

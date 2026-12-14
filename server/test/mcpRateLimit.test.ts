import { expect, test } from 'bun:test';
import { Hono } from 'hono';
import '../src/flows/dispatcher.js';
import { handleBridge, MCP_CALLS_PER_WINDOW, MCP_RATE_WINDOW_MS, openBridge } from '../src/flows/bridge.js';
import { HTTP } from '../src/platform/http.js';
import { rateLimit } from '../src/platform/rateLimit.js';
import type { ToolContext } from '../src/knowledge/memory.js';

const LIST = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });

test('a run token gets a limited number of calls to DuckDock\'s tool server in a window, then a refusal with the wait', async () => {
  const ctx = { projectId: 'p', taskId: null, author: 'Coder', readOnly: false, role: 'work', outcome: {}, skills: [], linked: [], output: [], worktree: '', contract: null } as unknown as ToolContext;
  const bridge = openBridge(ctx);
  const headers = { ...('headers' in bridge.spec ? bridge.spec.headers : {}), 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  const app = new Hono().all('/mcp', handleBridge);
  try {
    for (let call = 0; call < MCP_CALLS_PER_WINDOW; call += 1) {
      const answer = await app.request('/mcp', { method: 'POST', headers, body: LIST });
      expect(answer.status).toBe(HTTP.ok);
    }
    const refused = await app.request('/mcp', { method: 'POST', headers, body: LIST });
    expect(refused.status).toBe(HTTP.tooMany);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
  } finally { bridge.close(); }
});

test('the limit counts calls per caller inside a moving window', () => {
  const limit = rateLimit(2, MCP_RATE_WINDOW_MS);
  expect(limit.take('a', 0)).toBeNull();
  expect(limit.take('a', 1)).toBeNull();
  expect(limit.take('a', 2)).toBe(MCP_RATE_WINDOW_MS / 1000);
  expect(limit.take('b', 2)).toBeNull();
  expect(limit.take('a', MCP_RATE_WINDOW_MS + 1)).toBeNull();
});

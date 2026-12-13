import { afterAll, expect, test } from 'bun:test';
import { Hono } from 'hono';
import { serveMcp, type McpTool } from '../src/flows/bridge.js';
import { mcpName, mcpTools } from '../src/agents/adapters/duckdock/mcpTools.js';

const served: McpTool[] = [
  { name: 'echo', description: 'Say it back', effect: 'read', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }, run: (args) => `you said ${String(args.text)}` },
  { name: 'explode', description: 'Always fails', effect: 'write', inputSchema: { type: 'object', properties: {} }, run: () => { throw new Error('boom'); } },
];
const app = new Hono().all('/mcp', (c) => serveMcp(c, served, 'tester', 'outside'));
const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: app.fetch });
afterAll(() => server.stop(true));

test('a tool server of the step reaches the loop under the mcp name, with its errors and read-only hint', async () => {
  const link = await mcpTools({ outside: { type: 'http', url: `http://127.0.0.1:${server.port}/mcp`, headers: {} }, dead: { type: 'http', url: 'http://127.0.0.1:9/mcp', headers: {} } }, {});
  try {
    expect(link.tools.map((t) => [t.name, t.parallel])).toEqual([[mcpName('outside', 'echo'), true], [mcpName('outside', 'explode'), false]]);
    expect(link.tools[0]?.inputSchema).toEqual({ type: 'object', properties: { text: { type: 'string' } }, required: ['text'] });
    expect(link.failed).toHaveLength(1);
    expect(link.failed[0]).toStartWith('dead: ');
    const signal = new AbortController().signal;
    expect(await link.tools[0]?.run({ text: 'hi' }, signal)).toEqual({ text: 'you said hi', isError: false, pictures: [] });
    expect(await link.tools[1]?.run({}, signal)).toEqual({ text: 'boom', isError: true, pictures: [] });
  } finally { await link.close(); }
});

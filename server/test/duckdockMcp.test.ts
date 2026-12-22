import { afterAll, expect, test } from 'bun:test';
import { Hono } from 'hono';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serveMcp, type McpTool } from '../src/flows/bridge.js';
import { MCP_CALL_MS, mcpName, mcpTools, objectSchema } from '../src/agents/adapters/duckdock/mcpTools.js';

const served: McpTool[] = [
  { name: 'echo', description: 'Say it back', effect: 'read', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }, run: (args) => `you said ${String(args.text)}` },
  { name: 'explode', description: 'Always fails', effect: 'write', inputSchema: { type: 'object', properties: {} }, run: () => { throw new Error('boom'); } },
  { name: 'hang', description: 'Never answers in time', effect: 'read', inputSchema: { type: 'object', properties: {} }, run: () => new Promise((done) => setTimeout(() => done('late'), HANG_MS)) },
];
const HANG_MS = 2000;
const CALL_MS = 200;
const LONG = 'search_every_repository_of_the_organisation_for_matching_code_and_files';
const nested = {
  type: 'object' as const,
  properties: { filter: { $ref: '#/$defs/filter' }, mode: { anyOf: [{ type: 'string' }, { type: 'number' }] } },
  required: ['filter'],
  $defs: { filter: { type: 'object', properties: { name: { type: 'string' } } } },
  additionalProperties: false,
};
const odd: McpTool[] = [
  { name: 'get.page v2', description: 'Dots and spaces', effect: 'read', inputSchema: nested, run: (args) => `got ${JSON.stringify(args)}` },
  { name: LONG, description: 'A long name', effect: 'read', inputSchema: { type: 'object', properties: {} }, run: () => 'long' },
];
const app = new Hono().all('/mcp', (c) => serveMcp(c, served, 'tester', 'outside')).all('/odd', (c) => serveMcp(c, odd, 'tester', 'outside'));
const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: app.fetch });
afterAll(() => server.stop(true));

test('a tool server of the step reaches the loop under the mcp name, with its errors, and its read-only hint is not trusted', async () => {
  const link = await mcpTools({ outside: { type: 'http', url: `http://127.0.0.1:${server.port}/mcp`, headers: {} }, dead: { type: 'http', url: 'http://127.0.0.1:9/mcp', headers: {} } }, {});
  try {
    expect(link.tools.map((t) => [t.name, t.parallel])).toEqual([[mcpName('outside', 'echo'), false], [mcpName('outside', 'explode'), false], [mcpName('outside', 'hang'), false]]);
    expect(link.tools[0]?.inputSchema).toEqual({ type: 'object', properties: { text: { type: 'string' } }, required: ['text'] });
    expect(link.tools.every((t) => t.deferred === true)).toBe(true);
    expect(link.failed).toHaveLength(1);
    expect(link.failed[0]).toStartWith('dead: ');
    const signal = new AbortController().signal;
    expect(await link.tools[0]?.run({ text: 'hi' }, signal)).toEqual({ text: 'you said hi', isError: false, pictures: [] });
    expect(await link.tools[1]?.run({}, signal)).toEqual({ text: 'boom', isError: true, pictures: [] });
  } finally { await link.close(); }
});

test('a tool call that does not answer in its own time ends with an error instead of holding the run', async () => {
  const link = await mcpTools({ outside: { type: 'http', url: `http://127.0.0.1:${server.port}/mcp`, headers: {} } }, {}, CALL_MS);
  try {
    const hang = link.tools.find((t) => t.guardName === mcpName('outside', 'hang'));
    const started = Date.now();
    await expect(hang?.run({}, new AbortController().signal) ?? Promise.resolve()).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(HANG_MS);
  } finally { await link.close(); }
});

test('a tool server with odd names and nested schemas reaches the loop under safe names, with its whole schema and its real name for the guard', async () => {
  const link = await mcpTools({ 'my server': { type: 'http', url: `http://127.0.0.1:${server.port}/odd`, headers: {} } }, {});
  try {
    const [page, long] = link.tools;
    expect(page?.name).toBe('mcp__my_server__get_page_v2');
    expect(page?.guardName).toBe(mcpName('my server', 'get.page v2'));
    expect(page?.inputSchema).toEqual(nested);
    expect(long?.name).toMatch(/^mcp__my_server__search_every_repository_of_the_orga_[a-f0-9]{12}$/);
    expect(long?.name.length).toBe(64);
    expect(long?.guardName).toBe(mcpName('my server', LONG));
    expect(link.tools.every((t) => /^[a-zA-Z0-9_-]{1,64}$/.test(t.name))).toBe(true);
    expect((await page?.run({ filter: { name: 'x' } }, new AbortController().signal))?.text).toBe('got {"filter":{"name":"x"}}');
  } finally { await link.close(); }
});

test('a listed schema always becomes an object root, keeping what it says and dropping what breaks it', () => {
  const rebuilt: object = objectSchema({ not: { type: 'null' }, properties: { a: { type: 'string' } }, required: 'a', $defs: { x: {} } });
  expect(rebuilt).toEqual({ type: 'object', properties: { a: { type: 'string' } }, $defs: { x: {} } });
  expect(objectSchema(null)).toEqual({ type: 'object', properties: {} });
});

test('a command tool server starts in the working copy of the run, so the files it writes by a relative name land there', async () => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'duckdock-mcp-cwd-')));
  const link = await mcpTools({ where: { command: process.execPath, args: [join(import.meta.dir, 'kit', 'fixtures', 'stdio-mcp', 'server.ts')], env: {} } }, { PATH: process.env.PATH ?? '' }, MCP_CALL_MS, folder);
  try {
    expect(link.failed).toEqual([]);
    const answer = await link.tools[0]?.run({}, new AbortController().signal);
    expect(answer?.text).toBe(folder);
  } finally {
    await link.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

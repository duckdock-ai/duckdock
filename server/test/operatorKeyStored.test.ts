import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startInstance, type Instance } from './kit/instance.js';

const TEST_WITHIN_MS = 30_000;
const UNAUTHORIZED = 401;
const MCP_ACCEPT = 'application/json, text/event-stream';
let instance: Instance;
let localKey = '';

beforeAll(async () => {
  instance = await startInstance();
  localKey = readFileSync(join(instance.home, 'local.key'), 'utf8').trim();
}, TEST_WITHIN_MS);
afterAll(async () => { await instance.stop(); });

const asOperator = (path: string, method = 'GET') => fetch(`${instance.url}${path}`, { method, headers: { 'x-duckdock-local': localKey, 'x-duckdock-request': '1' } });
const listTools = (headers: Record<string, string>) => fetch(`${instance.url}/mcp/operator`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: MCP_ACCEPT, ...headers },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
});
const storedValues = () => {
  const copy = new Database(join(instance.home, 'duckdock.db'), { readonly: true });
  const values = copy.query<{ value: string }, []>('SELECT value FROM settings').all().map((row) => row.value);
  copy.close();
  return values;
};

test('the key of the outside connection is not kept in the database as it is', async () => {
  const made = await (await asOperator('/api/operator-access/rotate', 'POST')).json() as { key: string; command: string };
  expect(made.key.length).toBeGreaterThan(0);
  expect(made.command).toContain(made.key);
  expect(storedValues().filter((value) => value.includes(made.key))).toEqual([]);
  expect((await listTools({ authorization: `Bearer ${made.key}` })).ok).toBe(true);
  expect((await listTools({ authorization: 'Bearer not-the-key' })).status).toBe(UNAUTHORIZED);
}, TEST_WITHIN_MS);

test('the key is shown once: reading the connection later names no key', async () => {
  const later = await (await asOperator('/api/operator-access')).json() as Record<string, unknown>;
  expect(later.issued).toBe(true);
  expect(later.key).toBe('');
  expect(later.command).toBe('');
}, TEST_WITHIN_MS);

test('a new key ends the earlier one', async () => {
  const first = await (await asOperator('/api/operator-access/rotate', 'POST')).json() as { key: string };
  const second = await (await asOperator('/api/operator-access/rotate', 'POST')).json() as { key: string };
  expect((await listTools({ authorization: `Bearer ${first.key}` })).status).toBe(UNAUTHORIZED);
  expect((await listTools({ authorization: `Bearer ${second.key}` })).ok).toBe(true);
}, TEST_WITHIN_MS);

test('the command line opens the connection with the key of the machine', async () => {
  expect((await listTools({ 'x-duckdock-local': localKey })).ok).toBe(true);
  expect((await listTools({})).status).toBe(UNAUTHORIZED);
}, TEST_WITHIN_MS);

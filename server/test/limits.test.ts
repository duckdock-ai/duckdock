import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HOUR_MS = 3_600_000;
const NEAR_MS = 1_000;
const home = mkdtempSync(join(tmpdir(), 'duckdock-limits-'));
process.env.DUCKDOCK_HOME = home;
const db = await import('../src/db.js');
const { setConnection } = db;
const { limitLiftsAt, markLimited } = await import('../src/agents/connections.js');

const madeConnections: string[] = [];
const madeAgents: string[] = [];
const createConnection = (fields: Parameters<typeof db.createConnection>[0]) => { const made = db.createConnection(fields); madeConnections.push(made.id); return made; };
const createAgent = (fields: Parameters<typeof db.createAgent>[0]) => { const made = db.createAgent(fields); madeAgents.push(made.id); return made; };
afterAll(() => {
  for (const id of madeAgents) db.deleteAgent(id);
  for (const id of madeConnections) db.deleteConnection(id);
  rmSync(home, { recursive: true, force: true });
});

const connection = (name: string, provider: string) => { const made = createConnection({ name, runtime: 'claude-code', provider }); setConnection(made.id, { ok: 1, checked: Date.now() }); return made; };

test('a limit on the only connection says when the task may go on', () => {
  const only = connection('Only', 'anthropic');
  const agent = createAgent({ name: 'Alone', connection_id: only.id });
  expect(limitLiftsAt(agent)).toBeNull();
  const resets = Date.now() + HOUR_MS;
  markLimited(only.id, resets);
  expect(limitLiftsAt(agent)).toBe(resets);
});

test('a free connection of the same provider lets the task go on at once, another provider does not', () => {
  const own = connection('Own', 'openai');
  const elsewhere = connection('Elsewhere', 'openrouter');
  const agent = createAgent({ name: 'Paired', connection_id: own.id });
  const resets = Date.now() + HOUR_MS;
  markLimited(own.id, resets);
  expect(limitLiftsAt(agent)).toBe(resets);
  const spare = connection('Spare', 'openai');
  expect(Math.abs((limitLiftsAt(agent) ?? 0) - Date.now())).toBeLessThan(NEAR_MS);
  markLimited(spare.id, resets - NEAR_MS);
  expect(limitLiftsAt(agent)).toBe(resets - NEAR_MS);
  expect(elsewhere.id).not.toBe(own.id);
});

test('a revoked key or spent credit marks the connection failed so later tasks stop before running; an ordinary error does not', async () => {
  const { markFailed, requireConnection, runFailure, ConnectionRefused } = await import('../src/agents/connections.js');
  const revoked = createConnection({ name: 'Revoked', runtime: 'claude-code', provider: 'anthropic', auth: 'api_key' });
  const failedWith = (said: string) => markFailed(revoked.id, said, runFailure({ type: 'finished', ok: false, error: said }));
  setConnection(revoked.id, { ok: 1, checked: Date.now() });
  expect(failedWith('Error: tool crashed halfway')).toBeNull();
  expect(failedWith('API Error: 401 invalid x-api-key')?.ok).toBe(0);
  const lone = createAgent({ name: 'Lone', connection_id: revoked.id });
  expect(await requireConnection(lone).catch((e: unknown) => e)).toBeInstanceOf(ConnectionRefused);
});

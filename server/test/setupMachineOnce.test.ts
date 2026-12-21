import { expect, test } from 'bun:test';
import { setupRead } from '../src/admin/setup.js';
import { announce } from '../src/platform/bus.js';
import { cacheStats } from '../src/platform/cache.js';
import { run } from '../src/platform/command.js';
import { createConnection, deleteConnection, listConnections, setConnection } from '../src/db.js';

const MACHINE_CHECKS_MS = 60_000;
const machineLooks = () => cacheStats().find((one) => one.name === 'setup.machine')?.loads ?? 0;
const operator = { kind: 'operator' } as const;

test('opening a page reads the setup without looking at the programs of the machine again; recheck and a sign-in look again', async () => {
  const first = await run(setupRead, {}, operator);
  const again = await run(setupRead, {}, operator);
  expect(machineLooks()).toBe(1);
  expect(again.steps.map((step) => [step.id, step.state])).toEqual(first.steps.map((step) => [step.id, step.state]));
  await run(setupRead, { recheck: true }, operator);
  expect(machineLooks()).toBe(2);
  announce({ type: 'auth', provider: 'claude' });
  expect(machineLooks()).toBe(3);
  await run(setupRead, {}, operator);
  expect(machineLooks()).toBe(3);
}, MACHINE_CHECKS_MS);

test('a model connected in the first run shows as set up at once, without a recheck', async () => {
  await run(setupRead, {}, operator);
  const others = listConnections().filter((one) => one.ok);
  for (const other of others) setConnection(other.id, { ok: 0 });
  const made = createConnection({ name: 'First model', runtime: 'claude-code', provider: 'claude', auth: 'api_key' });
  try {
    setConnection(made.id, { ok: 1, checked: Date.now() });
    const agent = (await run(setupRead, {}, operator)).steps.find((step) => step.id === 'agent');
    expect(agent?.state).toBe('done');
    expect(agent?.value).toBe('First model · Claude');
  } finally {
    deleteConnection(made.id);
    for (const other of others) setConnection(other.id, { ok: 1 });
  }
}, MACHINE_CHECKS_MS);

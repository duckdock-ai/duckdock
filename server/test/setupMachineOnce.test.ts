import { expect, test } from 'bun:test';
import { setupRead } from '../src/admin/setup.js';
import { announce } from '../src/platform/bus.js';
import { cacheStats } from '../src/platform/cache.js';
import { run } from '../src/platform/command.js';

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

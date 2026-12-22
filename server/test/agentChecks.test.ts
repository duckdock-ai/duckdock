import { afterAll, beforeAll, expect, test } from 'bun:test';
import { z } from 'zod';
import { startInstance, type Instance } from './kit/instance.js';

const TEST_WITHIN_MS = 60_000;
const idShape = z.object({ id: z.string() });
const agentShape = z.object({ id: z.string(), name: z.string(), max_turns: z.number() });

let dock: Instance;

beforeAll(async () => { dock = await startInstance(); }, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); });

test('a second agent cannot take a name another agent has', async () => {
  const first = await dock.call('agent.create', { name: 'Scout' }, idShape);
  await expect(dock.call('agent.create', { name: 'scout ' }, idShape)).rejects.toThrow(/already an agent named/);
  const other = await dock.call('agent.create', { name: 'Finder' }, idShape);
  await expect(dock.call('agent.update', { id: other.id, name: 'Scout' }, z.unknown())).rejects.toThrow(/already an agent named/);
  await dock.call('agent.update', { id: first.id, name: 'Scout' }, z.unknown());
}, TEST_WITHIN_MS);

test('a name made of spaces is no name', async () => {
  await expect(dock.call('agent.create', { name: '   ' }, idShape)).rejects.toThrow(/needs a name/);
}, TEST_WITHIN_MS);

test('a turn limit below one is refused, not stored or dropped', async () => {
  await expect(dock.call('agent.create', { name: 'Negative', max_turns: -5 }, idShape)).rejects.toThrow(/max_turns/);
  await expect(dock.call('agent.create', { name: 'Zero', max_turns: 0 }, idShape)).rejects.toThrow(/max_turns/);
  const made = await dock.call('agent.create', { name: 'Ten', max_turns: 10 }, agentShape);
  expect(made.max_turns).toBe(10);
}, TEST_WITHIN_MS);

test('a connection that does not exist is refused with words, not a server error', async () => {
  await expect(dock.call('agent.create', { name: 'Lost', connection_id: 'nope' }, idShape)).rejects.toThrow(/no connection nope/);
}, TEST_WITHIN_MS);

test('a runtime that does not exist is refused', async () => {
  await expect(dock.call('agent.create', { name: 'Odd', runtime: 'nonsense' }, idShape)).rejects.toThrow(/no runtime nonsense/);
  const made = await dock.call('agent.create', { name: 'Own loop', runtime: 'duckdock' }, idShape);
  await expect(dock.call('agent.update', { id: made.id, runtime: 'nonsense' }, z.unknown())).rejects.toThrow(/no runtime nonsense/);
}, TEST_WITHIN_MS);

test('an agent made from a template cannot take a taken name', async () => {
  const templates = await dock.call('agent.templates', {}, z.array(z.object({ key: z.string(), name: z.string() })));
  const first = templates[0];
  if (!first) throw new Error('no shipped agent templates');
  await dock.call('agent.from_template', { template: first.key }, idShape);
  await expect(dock.call('agent.from_template', { template: first.key }, idShape)).rejects.toThrow(/already an agent named/);
}, TEST_WITHIN_MS);

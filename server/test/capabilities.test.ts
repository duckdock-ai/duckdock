import { afterAll, beforeAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';

const TEST_WITHIN_MS = 60_000;
const idShape = z.object({ id: z.string() });
const listShape = z.object({ capabilities: z.array(z.object({ kind: z.string(), id: z.string(), source: z.string(), needs: z.array(z.object({ kind: z.string(), id: z.string(), met: z.boolean() })) })) });
const lacksShape = z.object({ pipelines: z.array(z.object({ id: z.string(), lacks: z.array(z.string()) })) });

let dock: Instance;
let repo: string;
let projectId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'x\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Caps' }, idShape)).id;
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); rmSync(repo, { recursive: true, force: true }); });

test('the capability map lists steps, service actions with their needs, and commands', async () => {
  const steps = await dock.call('capability.list', { kind: 'step' }, listShape);
  expect(steps.capabilities.map((one) => one.id)).toEqual(expect.arrayContaining(['work', 'condition', 'call', 'each']));
  const actions = await dock.call('capability.list', { kind: 'action', words: 'github' }, listShape);
  expect(actions.capabilities.length).toBeGreaterThan(0);
  expect(actions.capabilities.every((one) => one.needs.some((need) => need.kind === 'connection' && need.id === 'github' && !need.met))).toBe(true);
  const described = await dock.call('capability.describe', { id: 'condition' }, z.object({ inputs: z.object({ required: z.array(z.string()) }), outputs: z.object({ outcomes: z.array(z.string()) }) }));
  expect(described.outputs.outcomes).toEqual(['pass', 'no']);
  expect(described.inputs.required).toEqual(['checks']);
  const command = await dock.call('capability.describe', { id: 'task.create' }, z.object({ kind: z.string(), inputs: z.unknown() }));
  expect(command.kind).toBe('command');
}, TEST_WITHIN_MS);

test('a pipeline that calls a pipeline that is gone says what it lacks', async () => {
  const child = await dock.call('pipeline.save', { project_id: projectId, name: 'Gone soon', purpose: 'p', steps: [{ name: 'Agree', type: 'human' }] }, idShape);
  const parent = await dock.call('pipeline.save', { project_id: projectId, name: 'Calls the gone', purpose: 'p', steps: [{ name: 'Call', type: 'call', settings: { flow: child.id } }] }, idShape);
  await dock.call('pipeline.delete', { id: child.id }, z.unknown());
  const lacks = (await dock.get('/api/state', lacksShape)).pipelines.find((p) => p.id === parent.id)?.lacks ?? [];
  expect(lacks.join(' ')).toContain('Call');
}, TEST_WITHIN_MS);

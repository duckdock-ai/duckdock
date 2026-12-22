import { afterAll, beforeAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';

const TEST_WITHIN_MS = 60_000;
const idShape = z.object({ id: z.string() });
const stateShape = z.object({
  agents: z.array(z.object({ id: z.string(), effort: z.string(), internet: z.string() })),
  pipelines: z.array(z.object({ id: z.string(), stages: z.array(z.object({ name: z.string(), limits: z.record(z.string(), z.unknown()).optional() })) })),
});

let dock: Instance;
let repo: string;
let projectId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'A repository for tests\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Effort' }, idShape)).id;
}, TEST_WITHIN_MS);

afterAll(async () => {
  await dock.stop();
  rmSync(repo, { recursive: true, force: true });
});

test('an agent keeps its effort and a step has none of its own', async () => {
  const agent = await dock.call('agent.create', { name: 'Careful', effort: 'high', internet: 'off' }, idShape);
  await expect(dock.call('pipeline.save', { project_id: projectId, name: 'Quick look', purpose: 'A light pass.', steps: [{ name: 'Look', type: 'work', agent: agent.id, limits: { effort: 'low', files: 'read' } }] }, idShape)).rejects.toThrow(/limits\.effort/);
  const pipeline = await dock.call('pipeline.save', { project_id: projectId, name: 'Quick look', purpose: 'A light pass.', steps: [{ name: 'Look', type: 'work', agent: agent.id, limits: { files: 'read' } }] }, idShape);
  const state = await dock.get('/api/state', stateShape);
  expect(state.agents.find((a) => a.id === agent.id)?.effort).toBe('high');
  expect(state.agents.find((a) => a.id === agent.id)?.internet).toBe('off');
  expect(state.pipelines.find((p) => p.id === pipeline.id)?.stages.find((s) => s.name === 'Look')?.limits).toEqual({ files: 'read' });
}, TEST_WITHIN_MS);

test('an effort that no model knows is refused', async () => {
  expect(dock.call('agent.create', { name: 'Odd', effort: 'turbo' }, idShape)).rejects.toThrow();
}, TEST_WITHIN_MS);

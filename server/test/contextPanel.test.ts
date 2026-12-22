import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { outputsOf } from '../src/chat/outputs.shared.js';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';

const made = z.object({ id: z.string() });
let dock: Instance;
let repo = '';
let projectId = '';

beforeAll(async () => {
  repo = repository({ 'AGENTS.md': '# Rules\n', 'CLAUDE.md': '@AGENTS.md\n' });
  mkdirSync(join(repo, '.duckdock'));
  writeFileSync(join(repo, '.duckdock', 'process.yaml'), 'version: 1\n');
  dock = await startInstance();
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Pond' }, made)).id;
});

afterAll(async () => {
  await dock.stop();
  rmSync(repo, { recursive: true, force: true });
});

test('the context panel names the instruction files and the process file of the repository', async () => {
  const shown = await dock.call('chat.context', { project_id: projectId }, z.object({ rules: z.array(z.object({ path: z.string(), kb: z.number() })), process: z.string(), layer: z.string() }));
  expect(shown).toEqual({ rules: [{ path: 'AGENTS.md', kb: 1 }, { path: 'CLAUDE.md', kb: 1 }], process: '.duckdock/process.yaml', layer: '' });
});

test('what a conversation made is read from its lines: tasks and pages it touched, files it wrote, images it was given', () => {
  const action = (kind: string, act: string, id: string) => ({ role: 'action', text: JSON.stringify({ kind, act, items: [{ command: 'x', title: id, id }], by: '' }), images: '[]' });
  const outputs = outputsOf([
    action('task', 'creates', 't1'), action('task', 'changes', 't1'), action('page', 'writes', 'p1'), action('task', 'removes', 't2'),
    { role: 'tool', text: 'Write {"file_path":"docs/plan.md","content":"x"}', images: '[]' },
    { role: 'tool', text: 'Read {"file_path":"README.md"}', images: '[]' },
    { role: 'user', text: 'look', images: '["shot-1.png"]' },
  ]);
  expect(outputs).toEqual({ tasks: ['t1'], pages: ['p1'], files: ['docs/plan.md'], images: ['shot-1.png'] });
});

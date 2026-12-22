import { expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createProject, saveChart } from '../src/db.js';
import { modelCharts } from '../src/models/modelCommands.js';
import { confirm, readModel } from '../src/models/manifest.js';
import { run } from '../src/platform/command.js';
import { scratch } from './kit/temp.js';

const root = scratch('chart-outcome');
const PATH = 'models/todo.model.json';
mkdirSync(join(root, 'models'), { recursive: true });
mkdirSync(join(root, 'src'), { recursive: true });
writeFileSync(join(root, 'src/tasks.ts'), 'export const tasks = [];\n');
writeFileSync(join(root, 'models/Todo.tla'), '---- MODULE Todo ----\nVARIABLES x\nInit == x = 0\nNext == x\' = x\nSafe == x = 0\n====\n');
writeFileSync(join(root, 'models/Todo.cfg'), 'INIT Init\nNEXT Next\nINVARIANT Safe\n');
writeFileSync(join(root, PATH), JSON.stringify({ title: 'Todo', spec: 'Todo.tla', config: 'Todo.cfg', rules: { Safe: 'x stays 0' }, covers: ['src/tasks.ts'] }));
const project = createProject({ name: 'Charts', repo_path: root, base_branch: 'main', slots: 1 });
const operator = { kind: 'operator' } as const;
const shown = async () => (await run(modelCharts, { project_id: project.id }, operator))[0];

test('a model nobody confirmed says so with what is unconfirmed now, and once confirmed without a checker it names what is missing', async () => {
  saveChart({ project_id: project.id, task_id: null, path: PATH, title: 'Todo', passed: false, chart: null, output: 'an old message' });
  const before = await shown();
  expect(before?.outcome).toBe('unconfirmed');
  expect(before?.output).toContain('src/tasks.ts');
  const model = readModel(root, PATH);
  if ('fault' in model) throw new Error(model.fault);
  confirm(root, model);
  const after = await shown();
  expect(after?.outcome).toBe('tool');
  expect(after?.lacks).toContain('checker');
  expect(after?.output).not.toContain('an old message');
});

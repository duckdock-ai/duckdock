import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createProject, keepTouchedNodes, setTask } from '../src/db.js';
import { run } from '../src/platform/command.js';
import { buildMap } from '../src/map/mapBuild.js';
import { changedDeclarations } from '../src/map/taskTouch.js';
import { overlapOf } from '../src/tasks/overlap.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { taskCodeReach } from '../src/tasks/overlapCommands.js';
import { taskContext } from '../src/tasks/taskContext.js';
import { commitAll, git } from './kit/git.js';
import { scratch } from './kit/temp.js';

const operator = { kind: 'operator' } as const;
const repo = scratch('map-overlap');
const copy = join(scratch('map-overlap-copy'), 'work');
afterAll(() => { rmSync(repo, { recursive: true, force: true }); rmSync(join(copy, '..'), { recursive: true, force: true }); });
const STORE = "export function save(value: string): string {\n  return value.trim();\n}\n";
const FLOW = "import { save } from '../db/store.js';\n\nexport function runFlow(input: string): string {\n  return save(input);\n}\n";
const files: Record<string, string> = {
  'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, module: 'esnext', moduleResolution: 'bundler', target: 'esnext' }, include: ['src'] }),
  'src/db/store.ts': STORE, 'src/flows/run.ts': FLOW,
};
for (const [path, text] of Object.entries(files)) { mkdirSync(join(repo, path, '..'), { recursive: true }); writeFileSync(join(repo, path), text); }
git(repo, 'init', '-q', '-b', 'main');
commitAll(repo, 'init');
const project = createProject({ name: 'Overlaps', repo_path: repo, base_branch: 'main', slots: 1 });
await buildMap(project, false);

const working = (title: string, scope: string) => {
  const made = run(taskCreate, { project_id: project.id, title, brief: { objective: 'Why.', deliver: 'A change.', scope, check: 'Tests pass.' } }, operator);
  return setTask(made.id, { status: 'running' }) ?? made;
};

test('the declarations a working copy changed are read from its diff against the fork point', async () => {
  git(repo, 'worktree', 'add', '-q', '-b', 'task', copy);
  writeFileSync(join(copy, 'src/db/store.ts'), STORE.replace('value.trim()', 'value.trim().toLowerCase()'));
  expect(await changedDeclarations(project, copy)).toEqual(['src/db/store.ts#save']);
});

test('two tasks changing the same declaration overlap on it, not only on its file', () => {
  const a = working('Lower the stored value', 'src/db/');
  const b = working('Trim the stored value twice', 'src/db/store.ts');
  keepTouchedNodes(project.id, a.id, ['src/db/store.ts#save']);
  keepTouchedNodes(project.id, b.id, ['src/db/store.ts#save']);
  expect(overlapOf(a, b)).toMatchObject({ kind: 'symbols', where: ['src/db/store.ts#save'], areas: ['·/db'] });
});

test('a task whose changed code calls what another task changes overlaps by dependency in other files', () => {
  const a = working('Change how values are saved', 'src/db/store.ts');
  const b = working('Change the flow', 'src/flows/run.ts');
  keepTouchedNodes(project.id, a.id, ['src/db/store.ts#save']);
  keepTouchedNodes(project.id, b.id, ['src/flows/run.ts#runFlow']);
  expect(overlapOf(a, b)).toMatchObject({ kind: 'dependency', where: ['src/flows/run.ts#runFlow → src/db/store.ts#save'] });
  const reach = run(taskCodeReach, { task_id: a.id }, operator);
  return reach.then((answer) => {
    expect(answer.areas).toEqual([{ id: '·/db', changed: 1, dependents_outside: 1, untested: 1 }]);
    expect(answer.overlaps.map((pair) => pair.kind)).toContain('dependency');
  });
});

test('the context of a task says where it lands in the code and which task works on the same code', async () => {
  const task = working('Trim saved values', 'src/db/store.ts');
  const context = await taskContext(task.id);
  expect(context).toContain('## Where this task lands in the code');
  expect(context).toContain('- src/db/store.ts (area ·/db; used by src/flows/run.ts; tasks working here:');
  expect(context).toContain('  1: export function save(value: string): string {');
  expect(context).toContain('## Tasks on the same code');
});

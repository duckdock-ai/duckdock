import { afterEach, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createProject, createTask, getTask, setTask, taskReport } from '../src/db.js';
import { run } from '../src/platform/command.js';
import { m } from '../src/platform/i18n.js';
import { modelCheck, modelConfirm } from '../src/models/modelCommands.js';
import { repository } from './kit/git.js';
import { scratch } from './kit/temp.js';

const spec = '---- MODULE Counter ----\nVARIABLE n\nInit == n = 0\nStep == n < 2 /\\ n\' = n + 1\nNext == Step\nSmall == n <= 2\n====\n';
const manifest = { title: 'Counter', spec: 'Counter.tla', config: 'Counter.cfg', rules: { Small: 'The counter stays small.' }, steps: { Step: 'the counter grows' }, covers: ['src/count.ts'] };
const repo = repository({
  'src/count.ts': 'export const count = (n: number) => n + 1;\n',
  'models/Counter.tla': spec,
  'models/Counter.cfg': 'INIT Init\nNEXT Next\nINVARIANT Small\n',
  'models/counter.model.json': JSON.stringify(manifest),
});
const project = createProject({ name: 'Models', repo_path: repo, base_branch: 'main', slots: 1 });
const task = createTask({ project_id: project.id, title: 'Model the counter' });
setTask(task.id, { worktree: repo });
const agent = { kind: 'agent', name: 'Coder', projectId: project.id, taskId: task.id } as const;

async function refusal(): Promise<string> {
  try { await run(modelCheck, { task_id: task.id, folder: 'models' }, agent); } catch (e) { return e instanceof Error ? e.message : String(e); }
  return '';
}

test('an agent whose check lacks the checker is told not to install it, and the task carries what is missing', async () => {
  run(modelConfirm, { task_id: task.id, path: 'models/counter.model.json' }, agent);
  const said = await refusal();
  expect(said).toContain(m().modelToolNotYours);
  expect(said).not.toContain('pipeline');
  const lacks = taskReport(getTask(task.id) ?? task).model_tool?.lacks ?? [];
  expect(lacks).toContain('checker');
  expect(lacks.at(-1)).toBe('checker');
  const java = said.indexOf('Java');
  if (lacks.includes('java') || lacks.includes('newerJava')) expect(java).toBeLessThan(said.indexOf('TLC is not installed'));
});

const FOUND_JAVA = 19;
const EXECUTABLE = 0o755;
function javaHomeWith(version: number): string {
  const home = scratch('java-home');
  mkdirSync(join(home, 'bin'));
  writeFileSync(join(home, 'bin', 'java'), `#!/bin/sh\necho 'openjdk version "${version}.0.2" 2024-01-16' >&2\n`, { mode: EXECUTABLE });
  return home;
}
const javaHome = process.env.JAVA_HOME;
afterEach(() => { if (javaHome === undefined) delete process.env.JAVA_HOME; else process.env.JAVA_HOME = javaHome; });

test('an agent whose machine has Java but not the checker is told the Java DuckDock found, not to look for it, and where Install really is', async () => {
  process.env.JAVA_HOME = javaHomeWith(FOUND_JAVA);
  run(modelConfirm, { task_id: task.id, path: 'models/counter.model.json' }, agent);
  const said = await refusal();
  expect(said).toContain(m().modelToolJavaFound(FOUND_JAVA, 'TLC'));
  expect(said.indexOf(m().modelToolJavaFound(FOUND_JAVA, 'TLC'))).toBeLessThan(said.indexOf('TLC is not installed'));
  expect(said).not.toContain('No Java was found');
  expect(said).not.toContain('on the task');
  expect(said).toContain('Settings › Models › Model check');
  expect(taskReport(getTask(task.id) ?? task).model_tool?.lacks).toEqual(['checker']);
});

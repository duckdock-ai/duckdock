import './kit/core.js';
import { expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { exportProject, importProject, PARTS } from '../src/admin/transfer.js';
import { pipelineSave } from '../src/flows/pipelineCommands.js';
import { run } from '../src/platform/command.js';
import { STEP } from '../src/shapes/steps.shared.js';
import { createProject, createTask, getTask, listTasks, setTask, updatePipeline, START, type Stage } from '../src/db.js';
import { PASS } from '../src/shapes/pipeline.shared.js';
import { repository } from './kit/git.js';

const operator = { kind: 'operator' } as const;
const parts = new Set(PARTS);

test('an imported project gets its own tasks: epic, release, caller and needs point at the copies, not the originals', async () => {
  const from = repository({ 'README.md': 'x\n' });
  const to = repository({ 'README.md': 'x\n' });
  const project = createProject({ name: 'Linked', repo_path: from, base_branch: 'main', slots: 1 });
  const epic = createTask({ project_id: project.id, title: 'Epic', kind: 'epic' });
  const child = createTask({ project_id: project.id, title: 'Child', parent_id: epic.id });
  const later = createTask({ project_id: project.id, title: 'Later' });
  setTask(later.id, { needs: JSON.stringify([child.id]), called_by: child.id, release_id: epic.id, run_id: 'gone' });
  const archive = JSON.parse(JSON.stringify(await exportProject(project.id, parts)));
  const made = await importProject(archive, { repoPath: to, baseBranch: 'main', parts, actor: operator });
  const copies = listTasks().filter((t) => t.project_id === made.project.id);
  const copyOf = (title: string) => copies.find((t) => t.title === title);
  const copied = copyOf('Later');
  expect(copyOf('Child')?.parent_id).toBe(copyOf('Epic')?.id ?? 'missing');
  expect(copied?.called_by).toBe(copyOf('Child')?.id ?? 'missing');
  expect(copied?.release_id).toBe(copyOf('Epic')?.id ?? 'missing');
  expect(JSON.parse(copied?.needs ?? '[]')).toEqual([copyOf('Child')?.id]);
  expect(copied?.run_id).toBeNull();
  expect(getTask(later.id)?.called_by).toBe(child.id);
  for (const dir of [from, to]) rmSync(dir, { recursive: true, force: true });
});

test('a damaged archive is refused with what is wrong, and a pipeline that would not pass its checks is left unpublished', async () => {
  const from = repository({ 'README.md': 'x\n' });
  const to = repository({ 'README.md': 'x\n' });
  const project = createProject({ name: 'Damaged', repo_path: from, base_branch: 'main', slots: 1 });
  const flow = run(pipelineSave, { name: 'Endless', steps: [{ name: 'Look', type: STEP.human }] }, operator);
  const looping: Stage = { id: 'w', name: 'Write', agent_id: '', kind: STEP.work };
  updatePipeline(flow.id, { stages: [looping], edges: [{ from: START, to: 'w', on: PASS }, { from: 'w', to: 'w', on: PASS }] });
  createTask({ project_id: project.id, title: 'On it', pipeline_id: flow.id });
  const archive = JSON.parse(JSON.stringify(await exportProject(project.id, parts)));
  await expect(importProject({ ...archive, tasks: [{ ...archive.tasks[0], status: 7 }] }, { repoPath: to, baseBranch: 'main', parts, actor: operator })).rejects.toThrow(/tasks\.0\.status/);
  const made = await importProject(archive, { repoPath: to, baseBranch: 'main', parts, actor: operator });
  expect(made.pipelines_unpublished.map((one) => one.name)).toEqual(['Endless (2)']);
  for (const dir of [from, to]) rmSync(dir, { recursive: true, force: true });
});

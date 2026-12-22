import './kit/core.js';
import { afterAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import '../src/flows/dispatcher.js';
import { createPipeline, createProject, getTask } from '../src/db.js';
import { neededBrief } from '../src/flows/handoff.js';
import { END, PASS, START } from '../src/shapes/pipeline.shared.js';
import { run } from '../src/platform/command.js';
import { taskApprove } from '../src/tasks/reviewCommands.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { repository } from './kit/git.js';
import { until } from './kit/wait.js';

const WAIT_MS = 10_000;
const FORM = JSON.stringify({ type: 'object', properties: { choice: { type: 'string', title: 'Chosen option' }, why: { type: 'string', title: 'Why' } }, required: ['choice'] });
const repo = repository({ 'README.md': 'x\n' });
afterAll(() => rmSync(repo, { recursive: true, force: true }));

test('what the person chose in the form of a decision reaches the task that waits for it', async () => {
  const project = createProject({ name: 'Decide', repo_path: repo, base_branch: 'main', slots: 1 });
  const decide = createPipeline({ name: 'Decide', stages: [{ id: 'person', name: 'Person decides', kind: 'human', agent_id: '', settings: { form: FORM } }], edges: [{ from: START, to: 'person', on: PASS }, { from: 'person', to: END, on: PASS }] });
  const operator = { kind: 'operator' } as const;
  const choice = run(taskCreate, { project_id: project.id, title: 'Choose the store', pipeline: decide.id, start: true }, operator);
  await until(async () => (getTask(choice.id)?.status === 'review' ? true : undefined), WAIT_MS, 'the decision to wait for the person');
  await run(taskApprove, { id: choice.id, values: { choice: 'Postgres', why: 'Several machines share Knowledge' } }, operator);
  await until(async () => (getTask(choice.id)?.status === 'done' ? true : undefined), WAIT_MS, 'the decision to be done');
  const plan = run(taskCreate, { project_id: project.id, title: 'Plan the migration', needs: [choice.id] }, operator);
  const brief = neededBrief(getTask(plan.id) ?? plan);
  expect(brief).toContain('Postgres');
  expect(brief).toContain('Several machines share Knowledge');
});

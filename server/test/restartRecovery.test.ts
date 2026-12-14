import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stepBegins } from '../src/flows/flow.js';
import { MAX_RESUMES, recoverInterrupted } from '../src/flows/recovery.js';
import { m } from '../src/platform/i18n.js';
import { STEP } from '../src/shapes/steps.shared.js';
import { createPipeline, createProject, createTask, getTask, listEvents, setTask, startRunRow, END, START, type Stage } from '../src/db.js';
import { PASS } from '../src/shapes/pipeline.shared.js';

const project = createProject({ name: 'Restarts', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-restarts-')), base_branch: 'main', slots: 1 });
const work: Stage = { id: 'w', name: 'Build', agent_id: '', kind: STEP.work };
const check: Stage = { id: 'c', name: 'Check', agent_id: '', kind: STEP.check };
const flow = createPipeline({ name: 'Restarted', stages: [work, check], edges: [{ from: START, to: 'w', on: PASS }, { from: 'w', to: 'c', on: PASS }, { from: 'c', to: END, on: PASS }] });

function running(stage: Stage) {
  const task = createTask({ project_id: project.id, title: `Cut at ${stage.name}`, pipeline_id: flow.id });
  const now = setTask(task.id, { status: 'running', stage_id: stage.id }) ?? task;
  stepBegins(now, flow, stage, '', true);
  return now;
}

test('a task is stopped after its open step was cut by restarts several times, not after cuts of earlier steps or of parallel runs', () => {
  const task = running(work);
  for (let run = 0; run < MAX_RESUMES; run++) startRunRow({ id: `r${run}`, kind: 'work', projectId: project.id, taskId: task.id, agent: 'Coder', runtime: 'duckdock', model: '', connectionId: null });
  recoverInterrupted();
  expect(getTask(task.id)?.status).toBe('ready');
  for (let cut = 1; cut < MAX_RESUMES; cut++) {
    setTask(task.id, { status: 'running' });
    recoverInterrupted();
  }
  expect(getTask(task.id)?.status).toBe('blocked');
  const next = getTask(task.id) ?? task;
  setTask(task.id, { status: 'running', stage_id: check.id });
  stepBegins(next, flow, check, '');
  recoverInterrupted();
  expect(getTask(task.id)?.status).toBe('ready');
});

test('a step DuckDock runs itself is started again after a restart without a note to an agent', () => {
  const task = running(check);
  recoverInterrupted();
  const now = getTask(task.id);
  expect(now?.status).toBe('ready');
  expect(now?.pending_input).toBe('');
  expect(listEvents(task.id).map((e) => e.text)).toContain(m().stepResumedAfterRestart(check.name));
});

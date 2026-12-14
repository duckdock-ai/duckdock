import { expect, test } from 'bun:test';
import { createProject, createTask, flowStore, getTask, newId, setTask, type Task } from '../src/db.js';
import { pastAttempts } from '../src/flows/pastAttempts.js';
import { m } from '../src/platform/i18n.js';
import { HOUR_MS } from '../src/platform/units.js';

const project = createProject({ name: 'Attempts', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const HOURS_AGO = 5;

function withSteps(task: Task, steps: { node: string; status: 'done' | 'held' | 'failed' | 'stopped' | 'running'; outcome?: string; note?: string }[]) {
  const runId = newId();
  flowStore.addRun({ id: runId, project_id: project.id, task_id: task.id, flow_id: 'f', flow_name: 'f', version_id: '', status: 'running', source: 'task', input: '{}', started: 1, ended: null });
  steps.forEach((step, at) => flowStore.addStep({ id: newId(), run_id: runId, seq: at + 1, node_id: step.node, name: step.node, kind: 'work', performer: 'agent', status: step.status, outcome: step.outcome ?? null, input: '', output: '', note: step.note ?? '', started: at + 1, ended: step.status === 'running' ? null : at + 2, tokens_in: 0, tokens_out: 0, tries: 0 }));
}

test('a fresh session of a step that ran before is told its last attempts and to recheck the hand-offs it relies on', () => {
  const now = Date.now();
  const study = createTask({ project_id: project.id, title: 'Study the cache' });
  setTask(study.id, { status: 'done' }, false);
  const task = createTask({ project_id: project.id, title: 'Fix the cache' });
  setTask(task.id, { needs: JSON.stringify([study.id]) }, false);
  withSteps(getTask(task.id) ?? task, [
    { node: 'work', status: 'failed', note: 'The run failed: tests did not build' },
    { node: 'review', status: 'done', outcome: 'pass' },
    { node: 'work', status: 'held', note: 'Used all turns' },
    { node: 'work', status: 'done', outcome: 'pass' },
    { node: 'work', status: 'stopped' },
    { node: 'work', status: 'running' },
  ]);
  const ended = (getTask(study.id)?.updated ?? now) + HOURS_AGO * HOUR_MS;
  const brief = pastAttempts(getTask(task.id) ?? task, { id: 'work' }, ended);
  expect(brief).toBe(m().attemptsBrief(
    [m().attemptLine('failed', '', 'The run failed: tests did not build'), m().attemptLine('held', '', 'Used all turns'), m().attemptLine('stopped', '', '')],
    [m().handoffAge('Study the cache', { hours: HOURS_AGO })],
  ));
  expect(brief).toContain('tests did not build');
  expect(pastAttempts(getTask(task.id) ?? task, { id: 'review' }, now)).toBe('');
});

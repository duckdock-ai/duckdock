import './kit/core.js';
import { ends } from '../src/shapes/stepResult.shared.js';
import { expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { switchStep } from '../src/flows/conditionStep.js';
import { flowProblems } from '../src/flows/route.js';
import { STEP } from '../src/shapes/steps.shared.js';
import { ELSE } from '../src/shapes/condition.shared.js';
import { PASS, START, type Stage } from '../src/shapes/pipeline.shared.js';
import { END } from '../src/flows/steps.js';
import { createProject, createTask } from '../src/db.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cases = JSON.stringify([
  { name: 'urgent', checks: [{ left: '{{task.title}}', operator: 'contains', right: 'outage' }] },
  { name: 'routine', checks: [{ left: '{{task.title}}', operator: 'not_empty', right: '' }] },
  { name: 'pass', checks: [{ left: 'x', operator: 'equals', right: 'x' }] },
]);
const route: Stage = { id: 'route', name: 'Route by severity', agent_id: '', kind: STEP.switch, settings: { cases } };
const project = createProject({ name: 'Switch', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-switch-')), base_branch: 'main', slots: 1 });
const taskTitled = (title: string) => createTask({ project_id: project.id, title });

test('a switch takes the first branch that fits, else otherwise; a reserved name is not a branch', () => {
  expect(switchStep(taskTitled('Database outage'), route)).toMatchObject(ends('urgent'));
  expect(switchStep(taskTitled('Rename a button'), route)).toMatchObject(ends('routine'));
  expect(switchStep(taskTitled(''), route)).toMatchObject(ends(ELSE));
});

test('every branch of a switch is an outcome that needs a line before publishing', () => {
  const edges = [{ from: START, to: route.id, on: PASS }, { from: route.id, to: END, on: 'urgent' }, { from: route.id, to: END, on: ELSE }];
  const missing = flowProblems({ stages: [route], edges }).flatMap((problem) => ('outcome' in problem ? [problem.outcome] : []));
  expect(missing).toEqual(['routine']);
});

test('a step that can be idle in a project says so in its type, so the publish proof tries it idle', async () => {
  const { stepRuns } = await import('../src/flows/stepRegistry.js');
  const { stepType } = await import('../src/flows/steps.js');
  const idling = stepRuns().filter(([, run]) => run.idle).map(([kind]) => kind);
  expect(idling.length).toBeGreaterThan(0);
  expect(idling.filter((kind) => stepType(kind)?.idles !== true)).toEqual([]);
});

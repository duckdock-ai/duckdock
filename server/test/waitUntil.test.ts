import './kit/core.js';
import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { stepRun } from '../src/flows/stepRegistry.js';
import { ends, waits, RESULT } from '../src/shapes/stepResult.shared.js';
import { STEP } from '../src/shapes/steps.shared.js';
import { createProject, createTask, getProject } from '../src/db.js';
import type { Stage } from '../src/shapes/pipeline.shared.js';

const made = createProject({ name: 'Wait', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-wait-')), base_branch: 'main', slots: 1 });
const project = getProject(made.id);
const waitStep = (until: string): Stage => ({ id: 'w', name: 'Wait for launch', agent_id: '', kind: STEP.wait, settings: { until } });
const runWait = (until: string, title = 'Launch') => {
  const run = stepRun(STEP.wait);
  if (!run || !project) throw new Error('wait step');
  return run.run({ task: createTask({ project_id: made.id, title }), project, stage: waitStep(until), timeoutMs: 0 });
};

test('a wait until a future date sleeps until it, a past one goes on, and a value that is no date stops for a person', async () => {
  const future = new Date(Date.now() + 86_400_000).toISOString();
  expect(await runWait(future)).toEqual(waits(Date.parse(future)));
  expect(await runWait('2020-01-01')).toMatchObject(ends('pass'));
  expect(await runWait('next tuesday')).toMatchObject({ kind: RESULT.holds });
  expect(await runWait('{{task.title}}', '2020-01-01T09:00')).toMatchObject(ends('pass'));
});

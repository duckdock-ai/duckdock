import { RESULT } from '../src/shapes/stepResult.shared.js';
import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { branchStep } from '../src/flows/branchStep.js';
import { STEP } from '../src/shapes/steps.shared.js';
import { createProject, createTask } from '../src/db.js';

const project = createProject({ name: 'Branches', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-branches-')), base_branch: 'main', slots: 1 });

test('a branches step without pipelines that exist stops for a person instead of starting nothing', () => {
  const task = createTask({ project_id: project.id, title: 'Fan out' });
  expect(branchStep(task, { id: 'b', name: 'Both', agent_id: '', kind: STEP.branches, settings: { flows: 'missing-one,missing-two' } })).toMatchObject({ kind: RESULT.holds });
});

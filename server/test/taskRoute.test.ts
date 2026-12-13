import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { createPipeline, createProject, listEvents } from '../src/db.js';
import { run, type Actor } from '../src/platform/command.js';
import { taskCreate } from '../src/tasks/taskCommands.js';

const folder = mkdtempSync(join(tmpdir(), 'duckdock-route-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const project = createProject({ name: 'Route', repo_path: folder, base_branch: 'main', slots: 1 });
const lead: Actor = { kind: 'lead', projectId: project.id };
const research = createPipeline({ name: 'Research', purpose: 'Questions that need reading, not code.', stages: [{ id: 's1', name: 'Read', kind: 'research', agent_id: '', settings: {} }], edges: [] });

test('the lead names why it chose a route, and the reason stays on the task', () => {
  const task = run(taskCreate, { project_id: project.id, title: 'Compare two caches', pipeline: research.id, route_reason: 'a reading question, which is what Research is for' }, lead);
  expect(listEvents(task.id).map((e) => e.text)).toContain('Route "Research" chosen by lead agent: a reading question, which is what Research is for');
});

test('a route without a reason is marked, and a missing pipeline is answered with the real ones', () => {
  const task = run(taskCreate, { project_id: project.id, title: 'Unexplained', pipeline: research.id }, lead);
  expect(listEvents(task.id).map((e) => e.text)).toContain('Route "Research" chosen by lead agent without a reason.');
  expect(() => run(taskCreate, { project_id: project.id, title: 'Lost', pipeline: 'nope' }, lead)).toThrow(new RegExp(`There is no pipeline "nope"\\. There are: .*${research.id} \\(Research\\)`));
});

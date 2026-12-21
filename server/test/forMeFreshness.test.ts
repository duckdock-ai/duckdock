import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, createTask } from '../src/db.js';
import { improvementPropose, improvementReject } from '../src/improve/improvements.js';
import { problemReport, problemResolve } from '../src/improve/problems.js';
import { onAnnounced } from '../src/platform/bus.js';
import { run, type Actor } from '../src/platform/command.js';

const repo = mkdtempSync(join(tmpdir(), 'duckdock-for-me-'));
afterAll(() => { rmSync(repo, { recursive: true, force: true }); });
const project = createProject({ name: 'For me', repo_path: repo, base_branch: 'main', slots: 1 });
const operator: Actor = { kind: 'operator' };

function told(): { count: () => number; stop: () => void } {
  const heard: string[] = [];
  const stop = onAnnounced({ improve: ({ project_id }) => heard.push(project_id) });
  return { count: () => heard.filter((id) => id === project.id).length, stop };
}

test('a proposal made and decided tells the screens of its project, so For me never shows a stale list', () => {
  const heard = told();
  const made = run(improvementPropose, { project_id: project.id, kind: 'purpose', title: 'Say what the flow is for', change: [] }, operator);
  expect(heard.count()).toBe(1);
  run(improvementReject, { id: made.id, reason: 'Not now' }, operator);
  expect(heard.count()).toBe(2);
  heard.stop();
});

test('a repeated problem report, which raises no new notice, still tells the screens, and so does resolving it', () => {
  const task = createTask({ project_id: project.id, title: 'Broken key' });
  const agent: Actor = { kind: 'agent', name: 'Coder', projectId: project.id, taskId: task.id };
  run(problemReport, { place: 'environment', what: 'The key is empty' }, agent);
  const heard = told();
  run(problemReport, { place: 'environment', what: 'The key is empty' }, agent);
  expect(heard.count()).toBe(1);
  run(problemResolve, { project_id: project.id, group: 'environment' }, operator);
  expect(heard.count()).toBe(2);
  heard.stop();
});

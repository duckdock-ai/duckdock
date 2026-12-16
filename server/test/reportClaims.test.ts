import { expect, test } from 'bun:test';
import { addEvidence, createProject, createTask } from '../src/db.js';
import { claimsBrief } from '../src/flows/reportLinks.js';
import { EVIDENCE_KIND } from '../src/shapes/evidence.shared.js';

const project = createProject({ name: 'Claims', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const linksOf = (taskId: string, status: 'failed' | 'passed', commands: string[]) =>
  addEvidence({ task_id: taskId, kind: EVIDENCE_KIND.links, step: 'Work', source: 'worker', head: '', tree: '', base: '', uncommitted: 0, status, data: JSON.stringify({ missing: { tasks: [], files: [], commands } }), ts: Date.now() });

test('a review step is told which checks of the report no tool call ran', () => {
  const task = createTask({ project_id: project.id, title: 'Claims a diff' });
  linksOf(task.id, 'failed', ['git diff']);
  const brief = claimsBrief(task.id);
  expect(brief).toContain('Do not take these points on trust');
  expect(brief).toContain('git diff');
});

test('a report whose claims were all found adds nothing to the review brief', () => {
  const task = createTask({ project_id: project.id, title: 'Claims what it ran' });
  linksOf(task.id, 'passed', []);
  expect(claimsBrief(task.id)).toBe('');
  expect(claimsBrief(createTask({ project_id: project.id, title: 'No report' }).id)).toBe('');
});

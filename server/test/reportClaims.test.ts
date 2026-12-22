import { expect, test } from 'bun:test';
import { addEvent, addEvidence, createProject, createTask, flowStore, newId, setTask } from '../src/db.js';
import { claimsBrief, unrunChecks } from '../src/flows/reportLinks.js';
import { fakeClock } from './kit/clock.js';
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

const WORKTREE = '/copy';
const STEP_APART_MS = 1000;
function stepRow(runId: string, seq: number, status: 'held' | 'running' | 'done', node = 'work') {
  flowStore.addStep({ id: newId(), run_id: runId, seq, node_id: node, name: 'Work', kind: 'work', performer: 'agent', status, outcome: null, input: '', output: '', note: '', started: Date.now(), ended: null, tokens_in: 0, tokens_out: 0, tries: 0 });
}
const called = (taskId: string, tool: string, input: Record<string, string>) => addEvent(taskId, 'tool', 'Coder', tool, { detail: JSON.stringify({ tool, input }) });

test('a check counts when it ran in an earlier run of the same step, through start_process or in the browser', () => {
  const clock = fakeClock();
  const task = createTask({ project_id: project.id, title: 'Serves the page' });
  const runId = newId();
  flowStore.addRun({ id: runId, project_id: project.id, task_id: task.id, flow_id: 'flow', flow_name: 'Flow', version_id: '', status: 'running', source: 'task', input: '{}', started: Date.now(), ended: null });
  setTask(task.id, { run_id: runId });
  stepRow(runId, 1, 'done', 'plan');
  called(task.id, 'Bash', { command: 'npm run lint' });
  clock.advance(STEP_APART_MS);
  stepRow(runId, 2, 'held');
  called(task.id, 'Bash', { command: 'npm test' });
  clock.advance(STEP_APART_MS);
  stepRow(runId, 3, 'running');
  called(task.id, 'mcp__duckdock__start_process', { name: 'dev', command: 'npm run dev -- --port $PORT --strictPort' });
  called(task.id, 'mcp__playwright__browser_navigate', { url: 'http://localhost:57239' });
  const claims = ['npm test', 'npm run dev -- --port $PORT --strictPort', 'opened http://localhost:57239 and read the heading', 'npm run lint', 'npm run build'];
  try { expect(unrunChecks(task.id, WORKTREE, claims)).toEqual(['npm run lint', 'npm run build']); } finally { clock.restore(); }
});

import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import '../src/flows/taskValues.js';
import { addEvidence, createAgent, createPipeline, createProject, createTask, endRunRow, flowStore, getTask, newId, RUN_KIND, setTask, startRunRow, type Task } from '../src/db.js';
import { run, type Actor } from '../src/platform/command.js';
import { announce, when } from '../src/platform/lifecycle.js';
import { logDecision } from '../src/tasks/decisionLog.js';
import { reportWeek } from '../src/notify/week.js';
import { spendOfAgent, spendOfTask } from '../src/projects/budget.js';
import { withTask } from '../src/flows/stepText.js';
import { taskRuns } from '../src/flows/flow.js';
import type { DecisionKind } from '../src/db.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-score-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const project = createProject({ name: 'Score', repo_path: copy, base_branch: 'main', slots: 1 });
const flow = createPipeline({ name: 'Build and review', purpose: 'Any change', stages: [], edges: [] });
const coder = createAgent({ name: 'Score coder' });
const operator: Actor = { kind: 'operator' };
const lead: Actor = { kind: 'lead', projectId: project.id };
const MINUTE = 60_000;
const scored: { taskId: string; outcome: string | number | undefined; returns: string | number | undefined; first: string | number | undefined }[] = [];
when('taskScored', (event) => { scored.push({ taskId: event.taskId, outcome: event.outcome, returns: event.returns, first: event.agent_first_time }); });

type Step = { name: string; performer?: string; status: 'done' | 'held' | 'failed'; outcome: string | null; weighted?: number };
function stepped(task: Task, steps: Step[]) {
  const runId = newId();
  const at = Date.now();
  flowStore.addRun({ id: runId, project_id: project.id, task_id: task.id, flow_id: flow.id, flow_name: flow.name, status: 'done', source: 'task', input: '{}', started: at - MINUTE, ended: at, version_id: '' });
  steps.forEach((s, seq) => flowStore.addStep({ id: newId(), run_id: runId, seq, node_id: s.name, name: s.name, kind: 'work', performer: s.performer ?? 'agent', status: s.status, outcome: s.outcome, note: '', started: at - MINUTE, ended: at, tries: 1, tokens_in: 0, tokens_out: 0, weighted: s.weighted ?? 0 }));
}

function worked(task: Task, weighted: number, model = 'claude-haiku-4-5') {
  const id = newId();
  startRunRow({ id, kind: RUN_KIND.work, projectId: project.id, taskId: task.id, agent: coder.name, runtime: 'claude-code', model, connectionId: null });
  endRunRow(id, 'ok', { tokens_in: weighted, tokens_out: 0, weighted });
}

const decide = (task: Task, kind: DecisionKind) => logDecision({ task, kind, actor: operator, why: kind === 'returned' ? 'Add the tests' : '' });
const made = (title: string) => createTask({ project_id: project.id, title, agent_id: coder.id, pipeline_id: flow.id });

const firstTime = made('Accepted at once');
worked(firstTime, 1000);
stepped(firstTime, [{ name: 'Build', status: 'done', outcome: 'pass', weighted: 1000 }]);
decide(firstTime, 'accepted');

const twice = made('Accepted after two returns');
worked(twice, 3000);
stepped(twice, [{ name: 'Build', status: 'done', outcome: 'pass' }, { name: 'Review', status: 'done', outcome: 'changes' }, { name: 'Build', status: 'done', outcome: 'pass' }, { name: 'Accept', performer: 'human', status: 'done', outcome: 'changes' }]);
decide(twice, 'returned');
decide(twice, 'accepted');

const pending = made('Returned and not yet redone');
worked(pending, 500);
decide(pending, 'returned');
setTask(pending.id, { status: 'ready' });

const broke = made('Failed');
worked(broke, 700);
stepped(broke, [{ name: 'Build', status: 'failed', outcome: null }]);
setTask(broke.id, { status: 'blocked' });
announce('taskFailed', { taskId: broke.id, reason: 'The build broke' });

const takenBack = made('Accepted, then undone');
worked(takenBack, 800);
decide(takenBack, 'accepted');
decide(takenBack, 'undone');

const byPipeline = made('Done by the pipeline alone');
worked(byPipeline, 400, 'claude-sonnet-4-6');
stepped(byPipeline, [{ name: 'Build', status: 'done', outcome: 'pass' }]);
addEvidence({ task_id: byPipeline.id, kind: 'check', step: 'Build', source: 'worker', head: '', tree: '', base: '', uncommitted: 0, status: 'failed', data: '{}', ts: Date.now() });
setTask(byPipeline.id, { status: 'done', delivered: 'merged' });

const working = made('Still working');
worked(working, 200);
setTask(working.id, { status: 'running' });

const scoreOf = (task: Task) => run(spendOfTask, { task_id: task.id }, lead).score;

test('a task reads as accepted first time, after returns, returned, failed or undone', () => {
  expect(scoreOf(firstTime)).toMatchObject({ outcome: 'first_time', returns: 0, weighted: 1000, agent: 'Score coder', pipeline: 'Build and review', model: 'claude-haiku-4-5' });
  expect(scoreOf(twice)).toMatchObject({ outcome: 'after_returns', returns: 2, weighted: 3000 });
  expect(scoreOf(pending)).toMatchObject({ outcome: 'returned', returns: 1 });
  expect(scoreOf(broke)).toMatchObject({ outcome: 'failed' });
  expect(scoreOf(takenBack)).toMatchObject({ outcome: 'undone' });
  expect(scoreOf(byPipeline)).toMatchObject({ outcome: 'first_time', landed: true, checks_failed: 1, model: 'claude-sonnet-4-6' });
  expect(scoreOf(working)).toBeNull();
});

test('the week sums the scores per agent, pipeline and model', () => {
  const week = run(reportWeek, { project_id: project.id }, lead);
  expect(week.score).toMatchObject({ tasks: 6, first_time: 2, after_returns: 1, returned: 1, failed: 1, undone: 1, returns: 3, first_time_share: 33, avg_returns: 0.5, cost_per_accepted: Math.round((1000 + 3000 + 500 + 700 + 800 + 400) / 3) });
  expect(week.score_by.agents.map((g) => [g.name, g.tasks])).toEqual([['Score coder', 6]]);
  expect(week.score_by.pipelines.map((g) => [g.name, g.tasks])).toEqual([['Build and review', 6]]);
  expect(week.score_by.models.find((g) => g.name === 'claude-sonnet-4-6')).toMatchObject({ tasks: 1, first_time: 1, first_time_share: 100 });
});

test('an agent page reads the same sums over its tasks in every project', () => {
  const agent = run(spendOfAgent, { agent_id: coder.id }, lead);
  expect(agent.score).toMatchObject({ tasks: 6, first_time: 2 });
  expect(agent.by_project.map((g) => [g.name, g.tasks])).toEqual([['Score', 6]]);
});

test('rules read the score of a task and hear when a task is scored', () => {
  expect(withTask('{{task.score}}', getTask(firstTime.id) ?? null)).toBe('first_time');
  expect(withTask('{{task.score.returns}} / {{task.score.cost}}', getTask(twice.id) ?? null)).toBe('2 / 3000');
  expect(withTask('[{{task.score}}]', getTask(working.id) ?? null)).toBe('[]');
  expect(scored.find((s) => s.taskId === twice.id && s.outcome === 'after_returns')).toMatchObject({ returns: 2 });
  expect(scored.find((s) => s.taskId === takenBack.id && s.outcome === 'undone')).toBeDefined();
  expect(scored.find((s) => s.taskId === broke.id)).toMatchObject({ outcome: 'failed' });
  expect(scored.find((s) => s.taskId === working.id)).toBeUndefined();
  expect(typeof scored.at(-1)?.first).toBe('number');
});

test('every run of a pipeline carries its facts', () => {
  const [facts] = taskRuns(twice.id).map((r) => r.facts);
  expect(facts).toMatchObject({ steps: 4, returns: 2, failed: 0, ms: MINUTE });
  expect(taskRuns(broke.id)[0]?.facts).toMatchObject({ failed: 1 });
});

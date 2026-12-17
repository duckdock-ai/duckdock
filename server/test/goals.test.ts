import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import '../src/flows/dispatcher.js';
import { createConnection, createProject, createTask, deleteConnection, endRunRow, forgetSettingsStartingWith, getGoal, listChat, newId, RUN_KIND, setConnection, setSetting, setTask, startRunRow } from '../src/db.js';
import { scriptedModel } from './fakeTurns.js';
import { payloadOf } from '../src/chat/chatInputs.js';
import { orm } from '../src/db/connection.js';
import { chatInputs } from '../src/db/schema/index.js';
import { goalSet, goalStop, watchGoals } from '../src/chat/goals.js';
import { weightedOfDollars } from '../src/agents/prices.js';
import { run } from '../src/platform/command.js';
import { m } from '../src/platform/i18n.js';
import { until } from './instance.js';

const WAKE_WITHIN_MS = 10_000;

watchGoals();
const lead = scriptedModel([{ text: 'On it.' }]);
const connection = createConnection({ name: 'Scripted', runtime: 'duckdock', auth: 'endpoint', base_url: lead.url, models: 'm' });
setConnection(connection.id, { ok: 1, checked: Date.now() });
setSetting('chat_runtime', 'duckdock');
setSetting('chat_connection', connection.id);
setSetting('chat_model', 'm');
afterAll(() => { lead.stop(); deleteConnection(connection.id); for (const key of ['chat_runtime', 'chat_connection', 'chat_model']) forgetSettingsStartingWith(key); });
const operator = { kind: 'operator' } as const;
const settled = () => new Promise((done) => { setTimeout(done, 0); });
const projectOf = (name: string) => createProject({ name, repo_path: mkdtempSync(join(tmpdir(), 'duckdock-goal-')), base_branch: 'main', slots: 1 });
const finish = (taskId: string) => setTask(taskId, { status: 'done' });
const reports = (conversationId: string) => listChat(conversationId).filter((line) => line.role === 'agent' && line.text.includes('Goal report'));

test('a goal needs a deadline or a budget, and an epic of this project', () => {
  const project = projectOf('Limits');
  const other = createTask({ project_id: projectOf('Other').id, title: 'Elsewhere', kind: 'epic' });
  expect(() => run(goalSet, { project_id: project.id, text: 'Ship it' }, operator)).toThrow(m().goal.needsLimit);
  expect(() => run(goalSet, { project_id: project.id, text: 'Ship it', hours: 2, epic_id: other.id }, operator)).toThrow(m().goal.epicMissing);
  expect(() => run(goalSet, { project_id: project.id, text: 'Ship it', until: '25:00' }, operator)).toThrow();
});

test('a goal wakes the lead of its conversation with the goal, and a task of its epic wakes it again', async () => {
  const project = projectOf('Wake');
  const epic = createTask({ project_id: project.id, title: 'Release', kind: 'epic' });
  const first = createTask({ project_id: project.id, title: 'Notes', parent_id: epic.id });
  createTask({ project_id: project.id, title: 'Tag', parent_id: epic.id });
  const goal = run(goalSet, { project_id: project.id, text: 'Finish the release', until: '23:59', budget: 20, epic_id: epic.id }, operator);
  await settled();
  const woken = () => orm.select().from(chatInputs).where(eq(chatInputs.conversation_id, goal.conversation_id)).all().map((row) => payloadOf(row).text);
  expect(woken()).toHaveLength(1);
  expect(orm.select().from(chatInputs).where(eq(chatInputs.conversation_id, goal.conversation_id)).all().map((row) => payloadOf(row).goal)).toEqual([goal.id]);
  expect(woken()[0]).toContain(m().goal.why.started);
  finish(first.id);
  await until(async () => woken().find((payload) => payload.includes(m().goal.why.done('Notes'))), WAKE_WITHIN_MS, 'the lead to be woken by the done task');
  await until(async () => lead.requests.find((one) => JSON.stringify(one.body).includes('Mode: Do')), WAKE_WITHIN_MS, 'a goal turn to run in Do mode');
  expect(getGoal(goal.id)?.status).toBe('active');
});

test('the goal is reached when its epic is done and posts one report of done, left, spent and decisions', async () => {
  const project = projectOf('Reached');
  const epic = createTask({ project_id: project.id, title: 'Docs', kind: 'epic' });
  const tasks = ['Guide', 'Reference'].map((title) => createTask({ project_id: project.id, title, parent_id: epic.id }));
  const goal = run(goalSet, { project_id: project.id, text: 'Write the docs', hours: 3, epic_id: epic.id }, operator);
  for (const task of tasks) finish(task.id);
  await settled();
  expect(getGoal(goal.id)?.status).toBe('reached');
  const [report, ...more] = reports(goal.conversation_id);
  expect(more).toEqual([]);
  expect(report?.text).toContain(m().goal.ended.reached);
  expect(report?.text).toContain('**Left** (0)');
  expect(report?.text).toContain('**Decisions needed** (0)');
  expect(report?.text).toContain('Tasks still running were not stopped');
});

test('the goal stops at its budget, and a stopped goal can not be stopped again', async () => {
  const project = projectOf('Budget');
  const task = createTask({ project_id: project.id, title: 'Spend' });
  const goal = run(goalSet, { project_id: project.id, text: 'Try things', budget: 1 }, operator);
  const runId = newId();
  startRunRow({ id: runId, kind: RUN_KIND.work, projectId: project.id, taskId: task.id, agent: 'Coder', runtime: 'duckdock', model: 'claude-opus-5-5', connectionId: null });
  endRunRow(runId, 'ok', { tokens_in: 0, tokens_out: 0, weighted: weightedOfDollars(1.5) }, 'claude-opus-5-5');
  setTask(task.id, { status: 'blocked' });
  await settled();
  expect(getGoal(goal.id)?.status).toBe('spent');
  expect(reports(goal.conversation_id)[0]?.text).toContain('$1.50 of $1.00');
  expect(() => run(goalStop, { id: goal.id }, operator)).toThrow(m().goal.missing);
});

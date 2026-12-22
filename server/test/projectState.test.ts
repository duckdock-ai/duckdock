import { expect, spyOn, test } from 'bun:test';
import { openConnection } from '../src/db/connection.js';
import { createProject, createTask, listChat, openConversation, saveMemory, setTask } from '../src/db.js';
import { actionCards } from '../src/chat/actionCards.js';
import { signedBy } from '../src/people/people.ee.js';
import { onAnnounced } from '../src/platform/bus.js';
import { run, type Actor } from '../src/platform/command.js';
import { reportState } from '../src/notify/projectState.js';
import { workOf, type WorkTask } from '../src/notify/projectState.shared.js';

const HOUR_MS = 3_600_000;
const at = (hoursAgo: number) => Date.now() - hoursAgo * HOUR_MS;
const one = (id: string, status: WorkTask['status'], more: Partial<WorkTask> = {}): WorkTask => ({ id, title: id, status, waiting: null, updated: 0, ...more });

test('the work of a project groups tasks under their epics with done of total, the ones that need someone first', () => {
  const work = workOf([
    one('epic-a', 'backlog', { kind: 'epic', updated: 2 }),
    one('epic-b', 'done', { kind: 'epic', updated: 9 }),
    one('a-done', 'done', { parent_id: 'epic-a' }),
    one('a-run', 'running', { parent_id: 'epic-a' }),
    one('a-stuck', 'blocked', { parent_id: 'epic-a', waiting: { kind: 'stopped', people: [] } }),
    one('a-review', 'review', { parent_id: 'epic-a', waiting: { kind: 'accept', people: [] } }),
    one('a-gone', 'backlog', { parent_id: 'epic-a', archived: 1 }),
    one('b-done', 'done', { parent_id: 'epic-b' }),
    one('loose', 'ready'),
    one('orphan', 'backlog', { parent_id: 'removed-epic' }),
  ]);
  expect(work.epics.map((e) => [e.epic.id, e.done, e.total])).toEqual([['epic-a', 1, 4], ['epic-b', 1, 1]]);
  expect(work.epics[0]?.tasks.map((t) => t.id)).toEqual(['a-stuck', 'a-review', 'a-run', 'a-done']);
  expect(work.loose.map((t) => t.id)).toEqual(['loose', 'orphan']);
  expect(work.running.map((t) => t.id)).toEqual(['a-run']);
  expect(work.waiting.map((t) => t.id)).toEqual(['a-review']);
  expect(work.stuck.map((t) => t.id)).toEqual(['a-stuck']);
  expect([work.done, work.total]).toEqual([2, 7]);
});

const project = createProject({ name: 'Liquidity bridge', repo_path: '/nowhere', base_branch: 'main', slots: 2 });
const anna: Actor = { kind: 'operator', person: { id: 'anna', name: 'Anna', effects: ['read', 'write', 'destructive'], manage: true } };

test('the state of a project tells what exists in its knowledge, where the work is and what changed lately', () => {
  const epic = createTask({ project_id: project.id, title: 'Settlement', kind: 'epic' });
  const running = createTask({ project_id: project.id, title: 'Retry budget', parent_id: epic.id });
  const stuck = createTask({ project_id: project.id, title: 'Partial fills', parent_id: epic.id });
  const finished = createTask({ project_id: project.id, title: 'Fee preview', parent_id: epic.id });
  setTask(running.id, { status: 'running', activity: 'Reading src/settlement.ts', run_started: at(1) });
  setTask(stuck.id, { status: 'blocked' });
  setTask(finished.id, { status: 'done' });
  const area = saveMemory({ project_id: project.id, kind: 'area', title: 'Architecture', body: '', author: 'Anna', origin: 'person' });
  saveMemory({ project_id: project.id, kind: 'plan', title: 'Plan', body: 'Ship the bridge', author: 'Anna', origin: 'person' });
  const decision = saveMemory({ project_id: project.id, kind: 'decision', title: 'Keep Keycloak', body: 'Because', parent_id: area.id, author: 'Anna', origin: 'person' });
  const diagram = saveMemory({ project_id: project.id, kind: 'diagram', title: 'Transfer states', body: '', parent_id: area.id, author: 'Anna', origin: 'person' });
  const old = saveMemory({ project_id: project.id, kind: 'decision', title: 'Old choice', body: '', author: 'Anna', origin: 'person' });
  saveMemory({ id: old.id, project_id: project.id, kind: 'decision', title: 'Old choice', body: '', author: 'Anna', origin: 'person', status: 'obsolete' });

  const state = run(reportState, { project_id: project.id }, anna);

  expect(state.counts).toEqual({ running: 1, waiting: 0, stuck: 1, done: 1, total: 3 });
  expect(state.epics).toEqual([{ id: epic.id, title: 'Settlement', state: 'running', done: 1, total: 3, tasks: [
    { id: stuck.id, title: 'Partial fills', status: 'blocked', waits: 'stopped' },
    { id: running.id, title: 'Retry budget', status: 'running', waits: null },
    { id: finished.id, title: 'Fee preview', status: 'done', waits: null },
  ] }]);
  expect(state.running).toEqual([{ id: running.id, title: 'Retry budget', agent: '', step: '', activity: 'Reading src/settlement.ts', since: expect.any(Number) }]);
  expect(state.stuck).toEqual([{ id: stuck.id, title: 'Partial fills' }]);
  expect(state.knowledge?.plan?.title).toBe('Plan');
  expect(state.knowledge?.areas).toEqual([expect.objectContaining({ id: area.id, title: 'Architecture', pages: 2 })]);
  expect(state.knowledge?.decisions.map((d) => d.id)).toEqual([decision.id]);
  expect(state.knowledge?.decisions_total).toBe(1);
  expect(state.knowledge?.diagrams.map((d) => d.id)).toEqual([diagram.id]);
  expect(state.changes?.map((c) => [c.kind, c.id])).toEqual(expect.arrayContaining([['done', finished.id], ['decision', decision.id], ['diagram', diagram.id]]));
  expect(state.changes?.every((c, i, all) => i === 0 || (all[i - 1]?.at ?? 0) >= c.at)).toBe(true);
});

test('the lead reading the state of a project opens it beside the chat and points at it', () => {
  const pointed: { kind: string; id: string; act: string }[] = [];
  const stop = onAnnounced({ point: (p) => pointed.push({ kind: p.kind, id: p.id, act: p.act }) });
  run(reportState, { project_id: project.id }, { kind: 'lead', projectId: project.id, mode: 'auto' });
  run(reportState, { project_id: project.id }, anna);
  stop();
  expect(pointed).toEqual([{ kind: 'view', id: 'state', act: 'opens' }]);
});

test('opening the state beside the chat is pointing, not a change, so it leaves no action card', () => {
  const conversation = openConversation(project.id, signedBy());
  const lead: Actor = { kind: 'lead', projectId: project.id, conversationId: conversation.id, mode: 'auto', did: actionCards(project.id, conversation.id, undefined) };
  run(reportState, { project_id: project.id }, lead);
  expect(listChat(conversation.id).filter((line) => line.role === 'action')).toEqual([]);
});

function statementsDuring(work: () => unknown): string[] {
  const client = openConnection();
  const prepared = spyOn(client, 'prepare');
  const queried = spyOn(client, 'query');
  try {
    work();
    return [...prepared.mock.calls, ...queried.mock.calls].map(([sql]) => sql);
  } finally { prepared.mockRestore(); queried.mockRestore(); }
}

test('the state of a project reads the tasks of that project only, and the screen asking only for knowledge and changes gets no work part', () => {
  const other = createProject({ name: 'Someone else', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
  createTask({ project_id: other.id, title: 'Not ours' });
  const fromTasks = (sql: string) => /from "tasks"/i.test(sql);
  const whole = statementsDuring(() => run(reportState, { project_id: project.id }, anna)).filter(fromTasks);
  expect(whole.length).toBeGreaterThan(0);
  expect(whole.every((sql) => /where/i.test(sql))).toBe(true);
  const screen = run(reportState, { project_id: project.id, parts: ['knowledge', 'changes'] }, anna);
  expect(screen.counts).toBeUndefined();
  expect(screen.epics).toBeUndefined();
  expect(screen.knowledge?.plan?.title).toBe('Plan');
  expect(screen.changes?.length).toBeGreaterThan(0);
});

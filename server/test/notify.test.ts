import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { addEvent, addSkillChange, createPipeline, createProject, endRunRow, flowStore, getTask, listNotices, newId, RUN_KIND, confirmMemory, saveMemory, setTask, startRunRow } from '../src/db.js';
import { run, type Actor } from '../src/platform/command.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { logDecision } from '../src/tasks/decisionLog.js';
import { notifySave, notifySettings } from '../src/notify/notifyCommands.js';
import { digestBrief, digestOf, digestText, grounded } from '../src/notify/digest.js';
import { waitingCount } from '../src/notify/report.shared.js';
import { reportWeek } from '../src/notify/week.js';
import { isQuiet } from '../src/people/notify.shared.js';
import { SECOND_MS } from '../src/platform/units.js';
import { notices, raise, watchAttention } from '../src/people/attention.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-notify-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const project = createProject({ name: 'Digest', repo_path: copy, base_branch: 'main', slots: 1 });
const flow = createPipeline({ name: 'Usual', purpose: 'Any change', stages: [], edges: [] });
const operator: Actor = { kind: 'operator' };
const lead: Actor = { kind: 'lead', projectId: project.id };
watchAttention();

function stepped(taskId: string, steps: { name: string; kind: string; status: 'done' | 'held' | 'failed'; outcome: string | null; tokens?: number; note?: string }[], runStatus: 'done' | 'stopped' = 'done') {
  const runId = newId();
  const at = Date.now();
  flowStore.addRun({ id: runId, project_id: project.id, task_id: taskId, flow_id: flow.id, flow_name: flow.name, status: runStatus, source: 'task', input: '{}', started: at, ended: at, version_id: '' });
  steps.forEach((s, seq) => flowStore.addStep({ id: newId(), run_id: runId, seq, node_id: s.name, name: s.name, kind: s.kind, performer: 'agent', status: s.status, outcome: s.outcome, note: s.note ?? '', started: at, ended: at, tries: 1, tokens_in: s.tokens ?? 0, tokens_out: 0 }));
}

function spent(taskId: string, kind: (typeof RUN_KIND)[keyof typeof RUN_KIND], tokens: number) {
  const id = newId();
  startRunRow({ id, kind, projectId: project.id, taskId, agent: 'Coder', runtime: 'claude-code', model: '', connectionId: null });
  endRunRow(id, 'ok', { tokens_in: tokens, tokens_out: 0 });
}

test('quiet hours wrap over midnight and are off when the window is empty', () => {
  const at = (h: number) => new Date(2026, 0, 1, h, 0);
  expect(isQuiet({ on: true, from: '22:00', to: '08:00' }, at(23))).toBe(true);
  expect(isQuiet({ on: true, from: '22:00', to: '08:00' }, at(7))).toBe(true);
  expect(isQuiet({ on: true, from: '22:00', to: '08:00' }, at(12))).toBe(false);
  expect(isQuiet({ on: false, from: '22:00', to: '08:00' }, at(23))).toBe(false);
  expect(isQuiet({ on: true, from: '09:00', to: '17:00' }, at(12))).toBe(true);
});

test('notification settings keep defaults, change per kind and hide a kind from the inbox', () => {
  const before = run(notifySettings, {}, operator);
  expect(before.kinds.decision).toEqual({ inbox: true, desktop: true, chat: false });
  expect(before.kinds.merged).toEqual({ inbox: true, desktop: false, chat: false });
  expect(before.digest).toEqual({ on: true, at: '09:00', lead: false });
  raise({ project_id: project.id, subject: 'budget:near', kind: 'budget', title: 'Near the limit', text: '', people: [] });
  expect(notices('operator').some((n) => n.kind === 'budget')).toBe(true);
  const after = run(notifySave, { kinds: { budget: { inbox: false } }, quiet: { on: true, from: '23:00', to: '07:00' } }, lead);
  expect(after.kinds.budget).toEqual({ inbox: false, desktop: true, chat: false });
  expect(after.kinds.decision).toEqual({ inbox: true, desktop: true, chat: false });
  expect(after.quiet).toEqual({ on: true, from: '23:00', to: '07:00' });
  expect(notices('operator').some((n) => n.kind === 'budget')).toBe(false);
  expect(() => run(notifySave, { chat: { connection: 'nowhere', channel: 'C1' } }, operator)).toThrow();
  expect(() => run(notifySave, { quiet: { on: true, from: '25:00', to: '07:00' } }, operator)).toThrow();
});

test('a task that waits, stops or finishes raises a notice of its kind', () => {
  const task = run(taskCreate, { project_id: project.id, title: 'Raise a notice', pipeline: flow.id, route_reason: 'a change' }, lead);
  setTask(task.id, { status: 'running' });
  setTask(task.id, { status: 'blocked' });
  setTask(task.id, { status: 'done' });
  const kinds = listNotices(50).filter((n) => n.task_id === task.id).map((n) => [n.kind, n.closed === null]);
  expect(kinds).toContainEqual(['stopped', false]);
  expect(kinds).toContainEqual(['merged', true]);
});

test('a task the person accepted raises no merged notice, so the bell clears when the decision is made', () => {
  const task = run(taskCreate, { project_id: project.id, title: 'Accepted by the person', pipeline: flow.id, route_reason: 'a change' }, lead);
  setTask(task.id, { status: 'running' });
  setTask(task.id, { status: 'review' });
  const waiting = getTask(task.id);
  if (!waiting) throw new Error('the task is gone');
  logDecision({ task: waiting, kind: 'accepted', actor: operator });
  setTask(task.id, { status: 'ready' });
  setTask(task.id, { status: 'running' });
  setTask(task.id, { status: 'done' });
  expect(listNotices(50).filter((n) => n.task_id === task.id && n.closed === null)).toEqual([]);
});

test('the digest counts knowledge waiting for confirmation among what waits, as the For me heading does', () => {
  const before = digestOf('operator').knowledge;
  const proposed = saveMemory({ project_id: project.id, kind: 'note', title: 'Deploys go out on Mondays', body: 'Learned from the chat.', author: 'Lead', origin: 'lead' });
  saveMemory({ project_id: project.id, kind: 'note', title: 'Written by a person', body: 'Already theirs.', author: 'Anna', origin: 'person' });
  const digest = digestOf('operator');
  expect(digest.knowledge.map((page) => page.title)).toEqual([...before.map((page) => page.title), 'Deploys go out on Mondays']);
  expect(waitingCount(digest)).toBe(digest.waiting.length + digest.questions.length + before.length + 1);
  expect(digestBrief(digest)).toContain(`waiting for you ${waitingCount(digest)}`);
  expect(digestText(digest)).toContain(`Knowledge waiting for confirmation: ${before.length + 1}`);
  confirmMemory(proposed.id);
  expect(digestOf('operator').knowledge).toEqual(before);
});

test('the digest and the week count finished, waiting, returned and failed work and tokens from the records', () => {
  const merged = run(taskCreate, { project_id: project.id, title: 'Add login', pipeline: flow.id, route_reason: 'a change' }, lead);
  const returned = run(taskCreate, { project_id: project.id, title: 'Fix the header', pipeline: flow.id, route_reason: 'a change' }, lead);
  const waiting = run(taskCreate, { project_id: project.id, title: 'Write the guide', pipeline: flow.id, route_reason: 'a change' }, lead);
  const failed = run(taskCreate, { project_id: project.id, title: 'Upgrade the build', pipeline: flow.id, route_reason: 'a change' }, lead);
  stepped(merged.id, [{ name: 'Build', kind: 'work', status: 'done', outcome: 'pass', tokens: 4000 }, { name: 'Merge', kind: 'merge', status: 'done', outcome: 'pass' }]);
  setTask(merged.id, { status: 'done', delivered: '{"after":"abc"}' });
  stepped(returned.id, [{ name: 'Build', kind: 'work', status: 'done', outcome: 'pass', tokens: 1000 }, { name: 'Review', kind: 'review', status: 'done', outcome: 'changes', note: 'No tests for the header' }]);
  addEvent(returned.id, 'review', 'Anna', 'returned', { detail: JSON.stringify({ correction: 'Use the design tokens', verdict: 'changes' }) });
  addEvent(returned.id, 'review', 'Anna', 'accepted', { detail: JSON.stringify({ verdict: 'pass' }) });
  setTask(returned.id, { status: 'done' });
  stepped(failed.id, [{ name: 'Check', kind: 'check', status: 'failed', outcome: 'fail', note: 'tsc: 3 errors' }], 'stopped');
  setTask(waiting.id, { status: 'review' });
  spent(merged.id, RUN_KIND.work, 4000);
  spent(returned.id, RUN_KIND.review, 600);

  const digest = digestOf('operator', Date.now() + SECOND_MS);
  expect(digest.finished.map((f) => [f.title, f.merged])).toEqual(expect.arrayContaining([['Add login', true], ['Fix the header', false]]));
  expect(digest.waiting.map((w) => w.title)).toContain('Write the guide');
  expect(digest.stuck.find((s) => s.title === 'Upgrade the build')).toMatchObject({ how: 'failed', why: 'tsc: 3 errors' });
  expect(digest.stuck.find((s) => s.title === 'Fix the header')?.how).toBe('returned');
  const ours = digest.spend.find((p) => p.project_id === project.id);
  expect(ours?.tokens).toBe(4600);
  expect(digest.tokens).toBe(digest.spend.reduce((sum, p) => sum + p.tokens, 0));
  expect(ours?.kinds.map((k) => k.kind)).toEqual(['work', 'review']);
  expect(digestText(digest)).toContain('Add login');

  const week = run(reportWeek, { project_id: project.id }, lead);
  expect(week.done).toBeGreaterThanOrEqual(2);
  expect(week.hands_free).toBe(week.done - 1);
  expect(week.returned).toBe(1);
  expect(week.reasons.map((r) => r.reason)).toEqual(expect.arrayContaining(['Use the design tokens', 'No tests for the header']));
  expect(week.by_role.map((r) => r.name)).toEqual(['work', 'review']);
  expect(week.by_step.find((s) => s.name === 'Build')?.tokens).toBe(5000);
  expect(week.days).toHaveLength(7);
  expect(week.days.reduce((sum, d) => sum + d.done, 0)).toBe(week.done);
  expect(getTask(waiting.id)?.status).toBe('review');
});

test('lessons, decision pages and improvements land in the week', () => {
  addSkillChange({ skill: 'header-tokens', file: 'SKILL.md', op: 'create', actor: 'Lessons', task_id: null, project_id: project.id, why: 'learned', before: null, after: 'x' });
  saveMemory({ project_id: project.id, kind: 'decision', title: 'Use the tokens', body: 'Always', author: 'Anna', origin: 'person' });
  const week = run(reportWeek, { project_id: project.id, weeks_ago: '0' }, lead);
  expect(week.lessons.map((l) => l.skill)).toContain('header-tokens');
  expect(week.decisions.map((d) => d.title)).toContain('Use the tokens');
});

test('the opening paragraph may only use numbers from the facts', () => {
  const facts = { finished: 3, tokens: 12000 };
  expect(grounded('Three tasks were done, 12,000 tokens spent.', facts)).toBe(true);
  expect(grounded('Five tasks, 7 of them merged.', facts)).toBe(false);
});

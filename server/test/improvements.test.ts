import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { addEvent, addSkillChange, createAgent, createPipeline, createProject, endRunRow, flowStore, getAgent, getPipeline, getTask, listTasks, newId, RUN_KIND, startRunRow } from '../src/db.js';
import { consentedTo, ConsentNeeded, run, type Actor } from '../src/platform/command.js';
import { taskCreate, taskUpdate } from '../src/tasks/taskCommands.js';
import { signalsOf } from '../src/improve/signals.js';
import { improvementAccept, improvementEvalSeed, improvementJudge, improvementList, improvementPropose, improvementReject } from '../src/improve/improvements.js';
import { answerOf, asked, dueForReview, SYSTEM } from '../src/improve/review.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-improve-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const project = createProject({ name: 'Improve', repo_path: copy, base_branch: 'main', slots: 1 });
const coder = createAgent({ name: 'Builder', prompt: 'Build it.' });
const reviewer = createAgent({ name: 'Checker', read_only: 1 });
const flow = createPipeline({ name: 'Usual', purpose: 'Any change', stages: [], edges: [] });
const lead: Actor = { kind: 'lead', projectId: project.id };
const operator: Actor = { kind: 'operator' };
const HOUR_MS = 3_600_000;

function stepped(taskId: string, steps: { name: string; kind: string; status: 'done' | 'held' | 'failed'; outcome: string | null; tries?: number; tokens?: number; note?: string }[]) {
  const runId = newId();
  const at = Date.now();
  flowStore.addRun({ id: runId, project_id: project.id, task_id: taskId, flow_id: flow.id, flow_name: flow.name, status: 'done', source: 'task', input: '{}', started: at, ended: at, version_id: '' });
  steps.forEach((s, seq) => flowStore.addStep({ id: newId(), run_id: runId, seq, node_id: s.name, name: s.name, kind: s.kind, performer: 'agent', status: s.status, outcome: s.outcome, note: s.note ?? '', started: at, ended: at, tries: s.tries ?? 1, tokens_in: s.tokens ?? 0, tokens_out: 0 }));
}

test('signals count returns, held and failed steps, rejections, refusals, tool use, lessons and routes that went back', () => {
  const first = run(taskCreate, { project_id: project.id, title: 'Add login', pipeline: flow.id, route_reason: 'a change' }, lead);
  const second = run(taskCreate, { project_id: project.id, title: 'Fix typo', pipeline: flow.id, route_reason: 'a change' }, lead);
  stepped(first.id, [{ name: 'Build', kind: 'work', status: 'done', outcome: 'pass', tokens: 1000 }, { name: 'Review', kind: 'review', status: 'done', outcome: 'changes', note: 'no tests' }, { name: 'Review', kind: 'review', status: 'done', outcome: 'changes', note: 'still no tests', tries: 2 }]);
  stepped(second.id, [{ name: 'Build', kind: 'work', status: 'held', outcome: null, tokens: 3000 }, { name: 'Check', kind: 'check', status: 'failed', outcome: 'fail' }]);
  addEvent(first.id, 'review', 'Anna', 'returned', { detail: JSON.stringify({ correction: 'Use the design tokens' }) });
  addEvent(second.id, 'guardrail', 'dock', 'Bash: outside the working copy', { detail: JSON.stringify({ tool: 'Bash', agent: 'Build', reason: 'outside the working copy' }) });
  addEvent(first.id, 'guardrail', 'dock', 'Bash: outside the working copy', { detail: JSON.stringify({ tool: 'Bash', agent: 'Build', reason: 'outside the working copy' }) });
  addEvent(first.id, 'tool', 'Checker', 'Read a.ts', { detail: JSON.stringify({ tool: 'Read' }) });
  addEvent(first.id, 'tool', 'Checker', 'Read b.ts', { detail: JSON.stringify({ tool: 'Read' }) });
  addEvent(first.id, 'tool_error', 'Builder', 'failed');
  addSkillChange({ skill: 'login-flow', file: 'SKILL.md', op: 'create', actor: 'Lessons', task_id: first.id, project_id: project.id, why: 'learned', before: null, after: 'x' });
  const ran = newId();
  startRunRow({ id: ran, kind: RUN_KIND.work, projectId: project.id, taskId: first.id, agent: 'Builder', runtime: 'claude-code', model: '', connectionId: null });
  endRunRow(ran, 'ok', { tokens_in: 500, tokens_out: 100 });
  run(taskUpdate, { id: second.id, agent_id: coder.id }, operator);

  const s = signalsOf(project.id, 1);
  const review = s.steps.find((x) => x.step === 'Review');
  expect(review).toMatchObject({ runs: 2, returned: 2, retried: 1, returned_in: [first.id], notes: ['no tests', 'still no tests'] });
  expect(s.steps.find((x) => x.step === 'Build')).toMatchObject({ runs: 2, passed: 1, held: 1, held_in: [second.id], tokens_per_run: 2000 });
  expect(s.steps.find((x) => x.step === 'Check')).toMatchObject({ failed: 1, failed_in: [second.id] });
  expect(s.rejections).toEqual([{ task_id: first.id, title: 'Add login', by: 'Anna', reason: 'Use the design tokens' }]);
  expect(s.refusals).toEqual([{ tool: 'Bash', agent: 'Build', reason: 'outside the working copy', count: 2, tasks: [second.id, first.id] }]);
  expect(s.tool_use).toEqual([{ agent: 'Checker', calls: 2, tools: { Read: 2 } }]);
  expect(s.tool_errors).toEqual([{ agent: 'Builder', count: 1, tasks: [first.id] }]);
  expect(s.lessons).toEqual([{ skill: 'login-flow', changes: 1, by: ['Lessons'], tasks: [first.id] }]);
  expect(s.tasks_worked).toBe(1);
  expect(s.spend.find((k) => k.kind === 'work')).toMatchObject({ tokens_in: 500, tokens_out: 100 });
  const back = s.routes_back.map((r) => ({ title: r.title, rerouted: r.rerouted, returned: r.returned_by_person, to: r.routed_to, now: r.now_on }));
  expect(back).toEqual([{ title: 'Add login', rerouted: false, returned: true, to: 'Usual', now: 'Usual' }, { title: 'Fix typo', rerouted: true, returned: false, to: 'Usual', now: 'Builder' }]);
  expect(signalsOf(project.id, 1, Date.now() + 2 * 24 * HOUR_MS).steps).toEqual([]);
});

test('a proposal is filed with evidence, accepted by a person through its command, and a rejection is remembered', async () => {
  const evidence = [{ signal: 'routes_back', count: 2, tasks: ['t1'], detail: 'small tasks went the long way' }];
  const made = run(improvementPropose, { kind: 'purpose', title: 'Say Usual is for features', why: 'routing', attempted: 'routing a typo', evidence, change: [{ command: 'pipeline.graph', input: { id: flow.id, purpose: 'A feature or a change in several places' } }] }, lead);
  expect(made).toMatchObject({ source: 'lead', author: 'lead agent', status: 'open', eval: 'none', attempted: 'routing a typo' });
  const again = run(improvementPropose, { kind: 'purpose', title: 'Same change, other words', evidence, change: [{ command: 'pipeline.graph', input: { purpose: 'A feature or a change in several places', id: flow.id } }] }, lead);
  expect(again.id).toBe(made.id);
  expect(again.evidence).toHaveLength(2);

  expect(() => run(improvementAccept, { id: made.id }, lead)).toThrow(ConsentNeeded);
  await expect(consentedTo('improvement.accept', () => run(improvementAccept, { id: made.id }, lead))).rejects.toThrow();
  const accepted = await run(improvementAccept, { id: made.id }, operator);
  expect(accepted).toMatchObject({ status: 'accepted', decided_by: 'operator', result: 'pipeline.graph' });
  expect(getPipeline(flow.id)?.purpose).toBe('A feature or a change in several places');
  expect(() => run(improvementPropose, { kind: 'purpose', title: 'x', change: [{ command: 'pipeline.graph', input: { id: flow.id, purpose: 'A feature or a change in several places' } }] }, lead)).toThrow('already accepted');

  const dropped = run(improvementPropose, { project_id: project.id, kind: 'tools', title: 'Drop the browser of the Checker', change: [{ command: 'agent.update', input: { id: reviewer.id, browser: false } }] }, operator);
  expect(dropped).toMatchObject({ source: 'person', eval: 'needed' });
  expect(() => run(improvementReject, { id: dropped.id, reason: '' }, operator)).toThrow();
  run(improvementReject, { id: dropped.id, reason: 'The Checker needs the browser for screenshots' }, operator);
  expect(() => run(improvementPropose, { kind: 'tools', title: 'Again', change: [{ command: 'agent.update', input: { browser: false, id: reviewer.id } }] }, lead)).toThrow('screenshots');
  expect(run(improvementList, { project_id: project.id, status: 'rejected' }, operator).map((p) => p.reason)).toEqual(['The Checker needs the browser for screenshots']);
});

test('a prompt change waits for the evals battery, a missing tool becomes a task, and only allowed commands are proposed', async () => {
  const prompt = run(improvementPropose, { kind: 'prompt', title: 'Tell the Builder to run the tests', evidence: [{ signal: 'review_returns', count: 2 }], change: [{ command: 'agent.update', input: { id: coder.id, prompt: 'Build it. Run the tests before you report.' } }] }, lead);
  expect(prompt.eval).toBe('needed');
  await expect(run(improvementAccept, { id: prompt.id }, operator)).rejects.toThrow('evals');
  const seed = run(improvementEvalSeed, { id: prompt.id }, operator);
  expect(seed.commands).toEqual([{ command: 'agent.update', input: { id: { $agent: 'Builder' }, prompt: 'Build it. Run the tests before you report.' } }]);
  run(improvementJudge, { id: prompt.id, verdict: 'better', note: 'review returns 2 → 0 over 2 reps' }, operator);
  expect(await run(improvementAccept, { id: prompt.id }, operator)).toMatchObject({ status: 'accepted', eval: 'better' });
  expect(getAgent(coder.id)?.prompt).toBe('Build it. Run the tests before you report.');

  expect(() => run(improvementPropose, { kind: 'rule', title: 'Delete it', change: [{ command: 'agent.delete', input: { id: coder.id } }] }, lead)).toThrow('agent.delete');
  expect(() => run(improvementPropose, { kind: 'purpose', title: 'Bad input', change: [{ command: 'pipeline.graph', input: { purpose: 7 } }] }, lead)).toThrow('pipeline.graph');
  expect(() => run(improvementPropose, { kind: 'missing', title: 'x' }, { kind: 'agent', name: 'Builder', projectId: project.id, taskId: null })).toThrow();

  const missing = run(improvementPropose, { kind: 'missing', title: 'A tool to read the CI log', attempted: 'explaining why the build failed', why: 'the lead cannot see CI' }, lead);
  const before = listTasks().filter((t) => t.project_id === project.id).length;
  const done = await run(improvementAccept, { id: missing.id }, operator);
  expect(done.status).toBe('accepted');
  const made = listTasks().filter((t) => t.project_id === project.id).find((t) => t.title.includes('A tool to read the CI log'));
  expect(listTasks().filter((t) => t.project_id === project.id).length).toBe(before + 1);
  expect(getTask(made?.id ?? '')?.description).toContain('explaining why the build failed');
});

test('a failing command marks the proposal failed with the reason, and the review answer is read out of the model text', async () => {
  const broken = run(improvementPropose, { project_id: project.id, kind: 'pipeline', title: 'Publish a pipeline that is gone', change: [{ command: 'pipeline.publish', input: { id: 'nope' } }] }, operator);
  const failed = await run(improvementAccept, { id: broken.id }, operator);
  expect(failed.status).toBe('failed');
  expect(failed.result).toContain('pipeline');

  expect(answerOf('Here:\n```json\n{"summary":"ok","proposals":[{"kind":"purpose","title":"t","confidence":0.9}]}\n```')).toEqual({ summary: 'ok', proposals: [{ kind: 'purpose', title: 't', confidence: 0.9 }] });
  expect(answerOf('no json here')).toBeUndefined();
  expect(dueForReview({ ...project, created: Date.now() - 8 * 24 * HOUR_MS }, Date.now(), 7)).toBe(true);
  expect(dueForReview({ ...project, created: Date.now() - 8 * 24 * HOUR_MS }, Date.now(), 0)).toBe(false);
  expect(dueForReview({ ...project, created: Date.now() }, Date.now(), 7)).toBe(false);
});

test('the review is taught to fix a vague when-to-call line and a prompt that repeats AGENTS.md, and it is shown that file', () => {
  expect(SYSTEM).toContain('"When to call"');
  expect(SYSTEM).toContain('AGENTS.md');
  writeFileSync(join(copy, 'AGENTS.md'), 'Run bun test before you hand in.');
  const shown = asked(project, signalsOf(project.id, 30));
  expect(shown).toContain('Run bun test before you hand in.');
  rmSync(join(copy, 'AGENTS.md'));
  expect(asked(project, signalsOf(project.id, 30))).toContain('(none)');
});

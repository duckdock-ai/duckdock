import './kit/core.js';
import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { createPipeline, createProject, createTask, decisionsOfTask, END, getProject, getTask, noteReport, pendingAccept, setTask, START, updateProject, type Stage } from '../src/db.js';
import { recordEvidence, seedEvidenceKinds } from '../src/flows/evidence.js';
import { PASS } from '../src/flows/steps.js';
import { ConsentNeeded, notingChange, run, type ChangeNote } from '../src/platform/command.js';
import { EVIDENCE_KIND } from '../src/shapes/evidence.shared.js';
import { STEP } from '../src/shapes/steps.shared.js';
import { taskAcceptReady, taskReadyToAccept } from '../src/tasks/readyBatch.js';
import { decisionHold, decisionRelease, taskAcceptUndo, taskApprove } from '../src/tasks/reviewCommands.js';

const operator = { kind: 'operator' } as const;
const READY = 5;
const folders: string[] = [];
seedEvidenceKinds();
const made = createProject({ name: 'Queue', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-queue-')), base_branch: 'main', slots: 1 });
updateProject(made.id, { risk_paths: JSON.stringify([{ pattern: 'db/**', level: 'high', why: 'migrations' }]) });
const project = getProject(made.id) ?? made;
const person: Stage = { id: 'person', name: 'Person', agent_id: '', kind: STEP.human };
const flow = createPipeline({ name: 'Person decides', stages: [person], edges: [{ from: START, to: person.id, on: PASS }, { from: person.id, to: END, on: PASS }] });
afterAll(() => { for (const folder of [project.repo_path, ...folders]) rmSync(folder, { recursive: true, force: true }); });

function copyWith(file: string): string {
  const folder = mkdtempSync(join(tmpdir(), 'duckdock-queue-task-'));
  folders.push(folder);
  const git = (...args: string[]) => spawnSync('git', args, { cwd: folder, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  writeFileSync(join(folder, 'README.md'), 'x\n');
  git('add', '-A');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'Start');
  mkdirSync(join(folder, 'db'));
  writeFileSync(join(folder, file), 'changed\n');
  return folder;
}

interface Made { file?: string; checks?: { command: string; passed: boolean }[]; unfinished?: string }
async function waiting(title: string, { file = 'src.txt', checks = [{ command: 'bun test', passed: true }], unfinished = '' }: Made = {}) {
  const task = createTask({ project_id: project.id, title, pipeline_id: flow.id });
  setTask(task.id, { stage_id: person.id, worktree: copyWith(file) }, false);
  noteReport(task.id, { work: { by: 'Coder', ts: Date.now(), summary: `${title} done.`, checks, criteria: [], unfinished } });
  const now = getTask(task.id) ?? task;
  if (checks.length) await recordEvidence({ task: now, project, kind: EVIDENCE_KIND.links, step: 'Work', source: 'worker', status: 'passed', data: { open: 0, items: [] } });
  setTask(task.id, { status: 'review' });
  return task.id;
}

const ready = await Promise.all(Array.from({ length: READY }, (_, at) => waiting(`Ready ${at + 1}`)));
const failed = await waiting('A check failed', { checks: [{ command: 'bun test', passed: false }] });
const unfinished = await waiting('Half done', { unfinished: 'The second endpoint is not written.' });
const risky = await waiting('Touches the migrations', { file: 'db/0001.sql' });
const unchecked = await waiting('Nothing checked', { checks: [] });

test('finished tasks whose checks really ran green and that touch no risky place are listed as ready together; the rest stay single with the reason', async () => {
  const sorted = await run(taskReadyToAccept, { project_id: project.id }, operator);
  expect(sorted.ready.map((one) => one.id).sort()).toEqual([...ready].sort());
  const why = Object.fromEntries(sorted.single.map((one) => [one.id, one.why]));
  expect(why[failed]).toBe('Not all green: bun test');
  expect(why[unfinished]).toBe('Waits for more than a plain acceptance');
  expect(why[risky]).toBe('Changes a risky path: db/0001.sql');
  expect(why[unchecked]).toBe('Its checks did not run');
});

test('the lead reaches accepting them together only with the person\'s consent', async () => {
  const lead = { kind: 'lead' as const, projectId: project.id, mode: 'auto' as const };
  expect(() => run(taskAcceptReady, { project_id: project.id, ids: ready }, lead)).toThrow(ConsentNeeded);
});

test('accept all can be taken back like one acceptance, task by task', async () => {
  const two = ready.slice(0, 2);
  const answer = await run(taskAcceptReady, { project_id: project.id, ids: two, undoable: true }, operator);
  expect(answer.accepted).toEqual(two);
  for (const id of two) expect(pendingAccept(id)).toBeDefined();
  const sorted = await run(taskReadyToAccept, { project_id: project.id }, operator);
  expect([sorted.accepting.map((one) => one.id).sort(), sorted.ready.length]).toEqual([[...two].sort(), READY - two.length]);
  for (const id of two) run(taskAcceptUndo, { id }, operator);
  for (const id of two) expect([pendingAccept(id), getTask(id)?.status]).toEqual([undefined, 'review']);
});

test('accept all runs the one-task acceptance for each ready task and leaves a task that needs a look waiting', async () => {
  const answer = await run(taskAcceptReady, { project_id: project.id, ids: [...ready, risky] }, operator);
  expect(answer.accepted).toEqual(ready);
  expect(answer.single.map((one) => one.id)).toEqual([risky]);
  for (const id of ready) expect([getTask(id)?.status, decisionsOfTask(id)[0]?.kind]).toEqual(['done', 'accepted']);
  expect(getTask(risky)?.status).toBe('review');
});

const noted = async (work: () => unknown): Promise<ChangeNote> => {
  const note: ChangeNote = { id: null, summary: '' };
  await notingChange(note, async () => { await work(); });
  return note;
};

test('an acceptance held for undo, one task or many, offers no second undo beside its own note', async () => {
  const one = await waiting('Held alone');
  const many = await Promise.all(['Held one', 'Held two'].map((title) => waiting(title)));
  expect((await noted(() => run(taskApprove, { id: one, undoable: true }, operator))).id).toBeNull();
  expect((await noted(() => run(taskAcceptReady, { project_id: project.id, ids: many, undoable: true }, operator))).id).toBeNull();
  for (const id of [one, ...many]) run(taskAcceptUndo, { id }, operator);
});

test('a change to a row with no name of its own is named by its task\'s title, never by an id', async () => {
  const note = await noted(() => run(decisionHold, { task_id: failed, why: 'wait for the release' }, operator));
  expect(note.summary).toContain('A check failed');
  expect(note.summary).not.toMatch(/[0-9a-f]{16}/);
  run(decisionRelease, { task_id: failed }, operator);
});

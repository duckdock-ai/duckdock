import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { createPipeline, createProject, createTask, decisionsOfTask, END, getProject, getTask, noteReport, pendingAccept, setTask, START, updateProject, type Stage } from '../src/db.js';
import { recordEvidence, seedEvidenceKinds } from '../src/flows/evidence.js';
import { PASS } from '../src/flows/steps.js';
import { ConsentNeeded, run } from '../src/platform/command.js';
import { EVIDENCE_KIND } from '../src/shapes/evidence.shared.js';
import { STEP } from '../src/shapes/steps.shared.js';
import { taskAcceptReady, taskReadyToAccept } from '../src/tasks/readyBatch.js';
import { taskAcceptUndo } from '../src/tasks/reviewCommands.js';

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
  expect(why[failed]).toBe('a check failed, is out of date or is missing');
  expect(why[unfinished]).toBe('it waits for more than a plain acceptance');
  expect(why[risky]).toBe('it touches a risky place of the project');
  expect(why[unchecked]).toBe('no check was run');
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
  expect([sorted.accepting.map((one) => one.id), sorted.ready.length]).toEqual([two, READY - two.length]);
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

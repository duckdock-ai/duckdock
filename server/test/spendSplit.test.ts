import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { addTaskSpent, createProject, endRunRow, getTask, newId, RUN_KIND, spendToday, startRunRow, taskSpend } from '../src/db.js';
import { run, type Actor } from '../src/platform/command.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { reportWeek } from '../src/notify/week.js';
import { splitOf, weightedOf } from '../src/shapes/tokens.shared.js';
import { pricedOf, REFERENCE_MODEL } from '../src/agents/prices.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-spend-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const project = createProject({ name: 'Spend', repo_path: copy, base_branch: 'main', slots: 1 });
const lead: Actor = { kind: 'lead', projectId: project.id };
const SPENT = { tokens_in: 1_000_000, tokens_out: 20_000, cache_read: 900_000, cache_write: 40_000 };

test('a run keeps the cache split as providers bill it, and every summary reads it', () => {
  const task = run(taskCreate, { project_id: project.id, title: 'Read the docs' }, lead);
  const id = newId();
  startRunRow({ id, kind: RUN_KIND.work, projectId: project.id, taskId: task.id, agent: 'Coder', runtime: 'claude-code', model: '', connectionId: null });
  const priced = pricedOf(REFERENCE_MODEL, SPENT);
  endRunRow(id, 'ok', priced);
  addTaskSpent(task.id, priced);
  expect(splitOf(SPENT)).toEqual({ fresh: 60_000, read: 900_000, write: 40_000, out: 20_000 });
  expect(weightedOf(priced)).toBe(255_000);
  expect(getTask(task.id)?.weighted).toBe(255_000);
  expect(getTask(task.id)).toMatchObject(SPENT);
  expect(taskSpend(task.id)[0]).toMatchObject(SPENT);
  expect(spendToday().find((row) => row.project_id === project.id)).toMatchObject(SPENT);
  const week = run(reportWeek, { project_id: project.id }, lead);
  expect(week.tokens).toBe(120_000);
  expect(week.cached).toBe(900_000);
  expect(week.days.reduce((sum, day) => sum + day.cached, 0)).toBe(900_000);
});

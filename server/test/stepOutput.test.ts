import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { emptyOutcome, REPORT_LIST_ITEMS, REPORT_SUMMARY_CHARS, REPORT_TEXT_CHARS, runTools } from '../src/flows/runtools.js';
import '../src/tasks/taskTools.js';
import { createProject, createTask, endRunRow, newId, NOTHING_SPENT, RUN_KIND, startRunRow } from '../src/db.js';
import type { ToolContext } from '../src/knowledge/memory.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-copy-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const tool = (name: string) => { const found = runTools().find((one) => one.name === name); if (!found) throw new Error(name); return found; };
const output = { type: 'object', required: ['colour'], properties: { colour: { type: 'string', enum: ['red', 'blue'] }, render: { type: 'string', format: 'file' } } };
const context = (): ToolContext => ({ projectId: 'p1', taskId: null, author: 'Worker', readOnly: false, role: 'work', outcome: emptyOutcome(), output, worktree: copy });

test('a step that asks for data refuses a result without it and keeps it when it fits', async () => {
  const ctx = context();
  expect(await tool('report_result').run({ summary: 'Done' }, ctx)).toContain('does not fit');
  expect(ctx.outcome.result).toBeNull();
  expect(await tool('report_result').run({ summary: 'Done', data: { colour: 'red' } }, ctx)).toContain('Recorded');
  expect(ctx.outcome.result?.data).toEqual({ colour: 'red' });
});

test('an agent hands a file from its working copy to later steps', async () => {
  const ctx = context();
  writeFileSync(join(copy, 'render.png'), 'png bytes');
  const said = await tool('attach_file').run({ path: 'render.png' }, ctx);
  expect(said).toContain('Attached render.png');
  expect(ctx.outcome.files.map((file) => file.name)).toEqual(['render.png']);
  expect(await tool('attach_file').run({ path: '../outside.txt' }, ctx)).toContain('inside the working copy');
});

test('a step contract holds the report until every mark is answered and the doubter has been asked', async () => {
  const project = createProject({ name: 'Contract', repo_path: copy, base_branch: 'main', slots: 1 });
  const task = createTask({ project_id: project.id, title: 'Contracted' });
  const ctx: ToolContext = { ...context(), output: null, projectId: project.id, taskId: task.id, contract: { doubt: true, marks: true } };
  expect(await tool('report_result').run({ summary: 'Done', unfinished: 'nothing' }, ctx)).toContain('also_changed, unverified missing');
  const marked = { summary: 'Done', unfinished: 'nothing', also_changed: 'nothing', unverified: 'the restart' };
  expect(await tool('report_result').run(marked, ctx)).toContain('ask_doubter');
  expect(ctx.outcome.result).toBeNull();
  const failedDoubt = newId();
  startRunRow({ id: failedDoubt, kind: RUN_KIND.doubt, projectId: project.id, taskId: task.id, agent: 'Doubter', runtime: 'claude-code', model: '', connectionId: null });
  endRunRow(failedDoubt, 'error', NOTHING_SPENT);
  expect(await tool('report_result').run(marked, ctx)).toContain('ask_doubter');
  const doubt = newId();
  startRunRow({ id: doubt, kind: RUN_KIND.doubt, projectId: project.id, taskId: task.id, agent: 'Doubter', runtime: 'claude-code', model: '', connectionId: null });
  endRunRow(doubt, 'ok', NOTHING_SPENT);
  expect(await tool('report_result').run(marked, ctx)).toContain('Recorded');
  expect(ctx.outcome.result?.unverified).toBe('the restart');
});

test('a long report is cut to its named limits and the agent is told so', async () => {
  const ctx: ToolContext = { ...context(), output: undefined };
  const long = 'word '.repeat(2000);
  const evidence = Array.from({ length: 40 }, (_, i) => ({ file: `src/f${i}.ts`, line: i, claim: 'shows it' }));
  const said = await tool('report_result').run({ summary: long, data: { answer: long, evidence } }, ctx);
  expect(said).toContain(String(REPORT_SUMMARY_CHARS));
  expect(ctx.outcome.result?.summary.length).toBeLessThanOrEqual(REPORT_SUMMARY_CHARS + 1);
  const data = ctx.outcome.result?.data ?? {};
  expect(String(data.answer).length).toBeLessThanOrEqual(REPORT_TEXT_CHARS + 1);
  expect(Array.isArray(data.evidence) ? data.evidence.length : 0).toBe(REPORT_LIST_ITEMS);
});

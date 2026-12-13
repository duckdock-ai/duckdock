import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { BLOCK, emptyOutcome, runTools } from '../src/flows/runtools.js';
import '../src/tasks/taskTools.js';
import { createProject, createTask, getTask, taskNeeds } from '../src/db.js';
import type { ToolContext } from '../src/knowledge/memory.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-blocks-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const project = createProject({ name: 'Blocks', repo_path: copy, base_branch: 'main', slots: 1 });
const block = (args: Record<string, unknown>, ctx: ToolContext) => { const found = runTools().find((one) => one.name === 'block_task'); if (!found) throw new Error('block_task'); return found.run(args, ctx); };
const context = (taskId: string): ToolContext => ({ projectId: project.id, taskId, author: 'Worker', readOnly: false, role: 'work', outcome: emptyOutcome(), worktree: copy });

test('an agent makes its own task wait for another, and a wait that closes a circle is refused', async () => {
  const schema = createTask({ project_id: project.id, title: 'Schema' });
  const api = createTask({ project_id: project.id, title: 'API' });
  const ctx = context(api.id);
  expect(await block({ kind: BLOCK.task, text: 'The API needs the new schema', task_id: schema.id }, ctx)).toContain('waits');
  expect(ctx.outcome.blocked).toEqual({ kind: BLOCK.task, text: 'The API needs the new schema', task: schema.id });
  expect(taskNeeds(getTask(api.id) ?? api)).toEqual([schema.id]);
  const back = context(schema.id);
  await block({ kind: BLOCK.task, text: 'Circle', task_id: api.id }, back);
  expect(back.outcome.blocked).toBeNull();
  expect(taskNeeds(getTask(schema.id) ?? schema)).toEqual([]);
});

test('later needs a sensible number of minutes; access is recorded for a person to act on', async () => {
  const task = createTask({ project_id: project.id, title: 'Deploy' });
  const later = context(task.id);
  expect(await block({ kind: BLOCK.later, text: 'The registry is down', minutes: 0 }, later)).toContain('between');
  expect(later.outcome.blocked).toBeNull();
  await block({ kind: BLOCK.later, text: 'The registry is down', minutes: 30 }, later);
  expect(later.outcome.blocked).toEqual({ kind: BLOCK.later, text: 'The registry is down', minutes: 30 });
  const access = context(task.id);
  await block({ kind: BLOCK.access, text: 'No deploy key' }, access);
  expect(access.outcome.blocked).toEqual({ kind: BLOCK.access, text: 'No deploy key' });
});

test('a project that lets agents start subtasks queues a proposed subtask in the same story at once; otherwise it waits in the backlog', async () => {
  const { updateProject } = await import('../src/db.js');
  const propose = runTools().find((one) => one.name === 'propose_task');
  if (!propose) throw new Error('propose_task');
  const story = createTask({ project_id: project.id, title: 'Checkout', kind: 'story' });
  const part = createTask({ project_id: project.id, title: 'Cart', parent_id: story.id });
  const idOf = (said: unknown) => String(said).match(/as (\w+)/)?.[1] ?? '';
  const waiting = getTask(idOf(await propose.run({ title: 'Payment form', description: 'Add the payment form.', same_story: true }, context(part.id))));
  expect(waiting?.status).toBe('backlog');
  expect(waiting?.parent_id).toBe(story.id);
  updateProject(project.id, { agents_start: 'on' });
  const started = getTask(idOf(await propose.run({ title: 'Receipt email', description: 'Send the receipt.', same_story: true }, context(part.id))));
  expect(started?.status).not.toBe('backlog');
  expect(started?.parent_id).toBe(story.id);
});

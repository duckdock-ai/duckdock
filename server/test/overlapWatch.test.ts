import { expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createProject, getTask, listEvents, openConversation, setTask, taskTouched, type Task } from '../src/db.js';
import { signedBy } from '../src/people/people.ee.js';
import { ensureWorktree } from '../src/platform/git.js';
import { announce, when } from '../src/platform/lifecycle.js';
import { run } from '../src/platform/command.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { watchOverlaps } from '../src/tasks/overlapWatch.js';
import { editedPath } from '../src/flows/agentEvents.js';
import { mailbox } from '../src/chat/mailbox.js';
import { NOTE } from '../src/flows/stepNotes.js';
import { repository } from './kit/git.js';
import { until, untilIdle } from './kit/wait.js';

const SEEN_WITHIN_MS = 5000;
const operator = { kind: 'operator' } as const;
const repo = repository({ 'cart.ts': 'export const total = 1;\n', 'search.ts': 'export const rank = 1;\n' });
const project = createProject({ name: 'Shop', repo_path: repo, base_branch: 'main', slots: 2 });
watchOverlaps();
const found: string[] = [];
when('overlapFound', ({ taskId, other }) => { found.push(`${taskId}>${other}`); });

async function working(title: string, scope: string): Promise<Task> {
  const made = run(taskCreate, { project_id: project.id, title, brief: { objective: 'Why.', deliver: 'A change.', scope, check: 'Tests pass.' } }, operator);
  const copy = await ensureWorktree(project, made);
  return setTask(made.id, { status: 'running', worktree: copy.worktree, branch: copy.branch }) ?? made;
}
const ranOver = (task: Task) => announce('agentRunOver', { taskId: task.id, calls: 1, readOnly: false, learns: false, ok: true, saved: false });
const fresh = (task: Task) => getTask(task.id) ?? task;
const toldAbout = (task: Task, other: Task) => listEvents(task.id).some((event) => event.text.includes(other.title) && event.text.includes('cart.ts'));

test('two running tasks that edit the same file are both told, once, and so is the lead', async () => {
  const totals = await working('Round the totals', 'search.ts');
  const tax = await working('Add the tax line', 'docs/');
  writeFileSync(join(totals.worktree ?? '', 'cart.ts'), 'export const total = 2;\n');
  ranOver(totals);
  await until(async () => (taskTouched(fresh(totals)).files.includes('cart.ts') ? true : undefined), SEEN_WITHIN_MS, 'the changed file of the first task');
  expect(toldAbout(fresh(totals), tax)).toBe(false);

  writeFileSync(join(tax.worktree ?? '', 'cart.ts'), 'export const total = 1.2;\n');
  ranOver(tax);
  await until(async () => (toldAbout(fresh(totals), tax) && toldAbout(fresh(tax), totals) ? true : undefined), SEEN_WITHIN_MS, 'both tasks told about each other');
  const noted = (task: Task, other: Task) => listEvents(task.id).some((event) => event.kind === NOTE && event.text.includes(other.title));
  expect(noted(fresh(totals), tax) && noted(fresh(tax), totals)).toBe(true);
  expect(fresh(totals).pending_input).toBe('');
  expect(fresh(tax).pending_input).toBe('');
  expect(found.toSorted()).toEqual([`${tax.id}>${totals.id}`, `${totals.id}>${tax.id}`].toSorted());

  const before = taskTouched(fresh(tax)).at;
  await untilIdle(() => Date.now() <= before, 'the clock to move past the first read');
  ranOver(tax);
  await until(async () => (taskTouched(fresh(tax)).at > before ? true : undefined), SEEN_WITHIN_MS, 'the second read');
  expect(found).toHaveLength(2);

  const lines = mailbox(project.id, { ...openConversation(project.id, signedBy()), session_id: 'on', resume_at: null }).join('\n');
  expect(lines).toContain('Round the totals');
  expect(lines).toContain('Add the tax line');
});

test('an edit tool call names the file it changes inside the worktree, and nothing outside it', () => {
  expect(editedPath('/work/copy', 'Edit', { file_path: '/work/copy/src/cart.ts' })).toBe('src/cart.ts');
  expect(editedPath('/work/copy', 'Write', { file_path: '/etc/hosts' })).toBeNull();
  expect(editedPath('/work/copy', 'Read', { file_path: '/work/copy/src/cart.ts' })).toBeNull();
});

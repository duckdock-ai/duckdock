import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, getTask, listTasks, openConversation, taskBrief, updateConversation } from '../src/db.js';
import { signedBy } from '../src/people/people.ee.js';
import { dockTools } from '../src/chat/leadTools.js';
import { briefText } from '../src/flows/stepBrief.js';
import { withTask } from '../src/flows/stepText.js';
import { run } from '../src/platform/command.js';
import { present } from '../src/platform/present.shared.js';
import { taskCreate, taskUpdate } from '../src/tasks/taskCommands.js';

const operator = { kind: 'operator' } as const;
const project = createProject({ name: 'Shop', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-brief-')), base_branch: 'main', slots: 1 });
function createTask(args: Record<string, unknown>) {
  const conversation = openConversation(project.id, signedBy());
  updateConversation(conversation.id, { mode: 'auto' });
  const tools = dockTools(project, { text: '', images: [], asked: true }, new AbortController().signal, { ...conversation, mode: 'auto' });
  return present(tools.find((one) => one.name === 'create_task'), 'create_task').run(args);
}
const titled = (title: string) => listTasks().filter((one) => one.title === title);
const route = { description: 'Totals are off by a cent.', changes_files: true, route_reason: 'It changes code.' };

test('the lead fills the four fields of the brief when it creates a task, and the task keeps them', async () => {
  await createTask({ ...route, title: 'Round the totals', objective: 'Totals match the receipt.', deliver: 'A fix with a test.', write_scope: 'src/cart/', check: 'bun test cart passes.' });
  const [made] = titled('Round the totals');
  expect(made && taskBrief(made)).toEqual({ objective: 'Totals match the receipt.', deliver: 'A fix with a test.', scope: 'src/cart/', check: 'bun test cart passes.' });
  expect(made?.description).toBe('Totals are off by a cent.');
});

test('a task without its brief is not created, and the lead is told which fields are missing', async () => {
  const said = await createTask({ ...route, title: 'No brief', objective: 'Something.' });
  expect(JSON.stringify(said)).toContain('deliver, check, write_scope');
  expect(titled('No brief')).toHaveLength(0);
});

test('the task agent reads the brief, and a pipeline step reads how to check it', () => {
  const made = run(taskCreate, { project_id: project.id, title: 'Explain the cart', brief: { objective: 'Know why carts drop.', deliver: 'An answer.', scope: 'nothing', check: 'It names the step where carts drop.' } }, operator);
  expect(briefText(made)).toContain('\n- Objective: Know why carts drop.');
  expect(briefText(made)).toContain('How the result is checked: It names the step where carts drop.');
  expect(withTask('Check: {{task.check}} / {{task.scope}}', made)).toBe('Check: It names the step where carts drop. / nothing');
});

test('changing one field of the brief keeps the others', () => {
  const made = run(taskCreate, { project_id: project.id, title: 'Keep the rest', brief: { objective: 'Why.', deliver: 'What.', scope: 'Where.', check: 'How.' } }, operator);
  run(taskUpdate, { id: made.id, brief: { check: 'How, better.' } }, operator);
  expect(taskBrief(getTask(made.id) ?? made)).toEqual({ objective: 'Why.', deliver: 'What.', scope: 'Where.', check: 'How, better.' });
  expect(briefText({ brief: '{}' })).toBe('');
});

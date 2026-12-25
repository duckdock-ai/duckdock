import { expect, test } from 'bun:test';
import { createProject, listTasks, openConversation, updateConversation } from '../src/db.js';
import { signedBy } from '../src/people/people.ee.js';
import { dockTools } from '../src/chat/leadTools.js';
import { modelTools } from '../src/flows/runtools.js';
import { present } from '../src/platform/present.shared.js';
import { scratch } from './kit/temp.js';

const project = createProject({ name: 'Todo', repo_path: scratch('lead-skills'), base_branch: 'main', slots: 1 });
function leadTool(name: string) {
  const conversation = openConversation(project.id, signedBy());
  updateConversation(conversation.id, { mode: 'auto' });
  return present(dockTools(project, { text: '', images: [], asked: true }, new AbortController().signal, { ...conversation, mode: 'auto' }).find((one) => one.name === name), name);
}
const brief = { description: 'The todo list state.', changes_files: true, route_reason: 'It writes a model.', objective: 'Prove the list never loses a todo.', deliver: 'A checked TLA+ model.', write_scope: 'models/', check: 'model_check passes.' };

test('a task the lead makes for model checking carries the model-check skill to its worker', async () => {
  const create = leadTool('create_task');
  expect(JSON.stringify(create.inputSchema.properties.skills)).toContain('model-check');
  await create.run({ ...brief, title: 'Model-check the todo state', skills: ['model-check'] });
  const made = listTasks().find((one) => one.title === 'Model-check the todo state');
  expect(made?.skills).toBe(JSON.stringify(['model-check']));
});

test('the worker is told the checker is DuckDock\'s and never to search the disk for it', () => {
  const check = present(modelTools.find((one) => one.name === 'model_check'), 'model_check');
  expect(check.description).toContain('never search the disk');
});

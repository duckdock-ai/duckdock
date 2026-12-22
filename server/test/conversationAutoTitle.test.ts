import { signedBy } from '../src/people/people.ee.js';
import { expect, test } from 'bun:test';
import { createProject, currentConversation, getConversation, recentChanges, rowsOf } from '../src/db.js';
import { chatSend, conversationUpdate } from '../src/chat/chatCommands.js';
import { run, type Actor } from '../src/platform/command.js';

const operator: Actor = { kind: 'operator' };
const conversationRows = () => recentChanges(20).flatMap(rowsOf).filter((row) => row.table === 'conversations');

test('the title DuckDock gives a conversation from its first message is not a change of the person', async () => {
  const project = createProject({ name: 'Titles', repo_path: '/nowhere/titles', base_branch: 'main', slots: 1 });
  const id = currentConversation(project.id, signedBy()).id;
  await run(chatSend, { project_id: project.id, request_id: 'first', text: 'Plan a small todo app' }, operator);
  expect(getConversation(id)?.title).toBe('Plan a small todo app');
  expect(conversationRows()).toEqual([]);
  run(conversationUpdate, { id, title: 'Todo app' }, operator);
  expect(conversationRows().map((row) => row.after)).toEqual([{ title: 'Todo app' }]);
});

import { expect, test } from 'bun:test';
import { addChat, createProject, currentConversation, getConversation, listChat, listConversations, openTaskThread, updateConversation } from '../src/db.js';
import { conversationMove } from '../src/chat/chatCommands.js';
import { historyLeftBehind } from '../src/chat/leadCarry.js';
import { signedBy } from '../src/people/people.ee.js';
import { run } from '../src/platform/command.js';

const operator = { kind: 'operator' } as const;
const from = createProject({ name: 'Shop', repo_path: '/nowhere/shop', base_branch: 'main', slots: 1 });
const to = createProject({ name: 'Billing', repo_path: '/nowhere/billing', base_branch: 'main', slots: 1 });

test('a conversation moved to another project takes its messages there and opens as the person\'s conversation in it', () => {
  const conversation = currentConversation(from.id, signedBy());
  addChat(from.id, 'user', 'How are invoices numbered?', { conversationId: conversation.id });
  addChat(from.id, 'agent', 'By the billing service, in order.', { conversationId: conversation.id });
  updateConversation(conversation.id, { session_id: 'session-in-shop', session_runtime: 'claude' });
  expect(run(conversationMove, { id: conversation.id, project_id: to.id }, operator)).toEqual({ moved: 'now', project_id: to.id });
  expect(getConversation(conversation.id)?.project_id).toBe(to.id);
  expect(listChat(conversation.id).map((line) => [line.project_id, line.text])).toEqual([[to.id, 'How are invoices numbered?'], [to.id, 'By the billing service, in order.']]);
  expect(currentConversation(to.id, signedBy()).id).toBe(conversation.id);
  expect(listConversations(from.id, signedBy()).map((one) => one.id)).not.toContain(conversation.id);
  expect(currentConversation(from.id, signedBy()).id).not.toBe(conversation.id);
});

test('the lead agent of the new project starts a fresh session and carries the earlier messages over', () => {
  const moved = currentConversation(to.id, signedBy());
  expect(moved.session_id).toBeNull();
  expect(historyLeftBehind(moved)).toBe(true);
  expect(historyLeftBehind(currentConversation(from.id, signedBy()))).toBe(false);
});

test('a thread about a task stays with its task', () => {
  const thread = openTaskThread({ id: 'task-1', project_id: from.id, title: 'Fix rounding' }, signedBy());
  expect(() => run(conversationMove, { id: thread.id, project_id: to.id }, operator)).toThrow('stays with its task');
});

test('a conversation cannot be moved into a project that does not exist', () => {
  const conversation = currentConversation(from.id, signedBy());
  expect(() => run(conversationMove, { id: conversation.id, project_id: 'missing' }, operator)).toThrow();
  expect(getConversation(conversation.id)?.project_id).toBe(from.id);
});

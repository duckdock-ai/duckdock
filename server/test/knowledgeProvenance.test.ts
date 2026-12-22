import { signedBy } from '../src/people/people.ee.js';
import { expect, test } from 'bun:test';
import { addChat, createProject, createTask, currentConversation, getMemory, lineSaid, listChat, listMemoryVersions } from '../src/db.js';
import { run, type Actor } from '../src/platform/command.js';
import { announce } from '../src/platform/lifecycle.js';
import { memoryConfirm, memoryDiscard, memorySave, memorySection } from '../src/knowledge/memoryCommands.js';
import { propose, proposalAccept } from '../src/knowledge/proposals.js';
import { showSaved } from '../src/chat/savedPages.js';
import { savedOf } from '../src/chat/saved.shared.js';
import { sourcedPages } from '../src/knowledge/pageSource.js';
import { rememberInterval } from '../src/settings/config.js';
import { present } from '../src/platform/present.shared.js';

const project = createProject({ name: 'Provenance', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const operator: Actor = { kind: 'operator' };
const conversation = currentConversation(project.id, signedBy());
const asked = present(addChat(project.id, 'user', 'The researcher must stay read-only.', { conversationId: conversation.id, uuid: 'turn-1' }), 'the asked line');
const lead: Actor = { kind: 'lead', projectId: project.id, conversationId: conversation.id, mode: 'auto', message: () => lineSaid(conversation.id, 'turn-1') };

test('a page the lead agent saves in a chat names that conversation and message, and the chat shows it with a link', () => {
  const started = Date.now();
  const page = run(memorySave, { project_id: project.id, kind: 'decision', title: 'Researcher agent is read-only', body: 'No skills.' }, lead);
  const [version] = listMemoryVersions(page.id);
  expect(version).toMatchObject({ origin: 'lead', conversation_id: conversation.id, message_id: asked.id, confirmed: 0 });
  const listed = sourcedPages(project.id).find((p) => p.id === page.id);
  expect(listed?.source).toMatchObject({ origin: 'lead', conversation: { id: conversation.id, message_id: asked.id }, task: null });

  showSaved(project.id, conversation.id, 'lead', started);
  const line = listChat(currentConversation(project.id, signedBy()).id).findLast((l) => l.role === 'knowledge');
  expect(line && savedOf(line.text)).toEqual({ by: 'lead', pages: [{ id: page.id, title: 'Researcher agent is read-only' }], notes: [], tokens: 0 });
});

test('a turn that saved nothing adds no line', () => {
  const before = listChat(currentConversation(project.id, signedBy()).id).length;
  expect(showSaved(project.id, conversation.id, 'lead', Date.now() + 1)).toBeUndefined();
  expect(listChat(currentConversation(project.id, signedBy()).id)).toHaveLength(before);
});

test('discarding a lead change brings back the text a person confirmed, and a page no person confirmed goes away', () => {
  const own = run(memorySave, { project_id: project.id, kind: 'note', title: 'Release day', body: 'Fridays.' }, operator);
  run(memorySection, { project_id: project.id, id: own.id, heading: 'Why', body: 'Guessed by the agent.' }, lead);
  expect(getMemory(own.id)?.confirmed).toBe(0);
  const back = run(memoryDiscard, { id: own.id }, operator);
  expect(back.page).toMatchObject({ body: 'Fridays.', confirmed: 1 });

  const made = run(memorySave, { project_id: project.id, kind: 'decision', title: 'Agent network refuses github.com', body: 'x' }, lead);
  expect(run(memoryDiscard, { id: made.id }, operator).page).toBeNull();
  expect(getMemory(made.id)).toBeUndefined();

  const kept = run(memorySave, { project_id: project.id, kind: 'decision', title: 'Outside skills are adapted copies', body: 'y' }, lead);
  run(memoryConfirm, { id: kept.id }, operator);
  run(memorySection, { project_id: project.id, id: kept.id, heading: 'More', body: 'z' }, lead);
  expect(run(memoryDiscard, { id: kept.id }, operator).page).toMatchObject({ body: 'y', confirmed: 1 });
  expect(() => run(memoryDiscard, { id: kept.id }, lead)).toThrow();
});

test('knowledge a task proposes lands unconfirmed when its task ends, names the task, and is confirmed only by a person', () => {
  const task = createTask({ project_id: project.id, title: 'Find the network rule' });
  const landed = propose({ projectId: project.id, taskId: task.id, author: 'Researcher', kind: 'note', title: 'Network allow list', body: 'github.com is refused.' });
  announce('runOver', { taskId: task.id, how: 'done' });
  const page = getMemory(landed.id);
  expect(page?.confirmed).toBe(0);
  expect(sourcedPages(project.id).find((p) => p.id === landed.id)?.source).toMatchObject({ origin: 'agent', author: 'Researcher', task: { id: task.id, title: 'Find the network rule' }, conversation: null });

  const other = createTask({ project_id: project.id, title: 'Second look' });
  const byLead = propose({ projectId: project.id, taskId: other.id, author: 'Researcher', kind: 'note', title: 'Proxy rule', body: 'a' });
  run(proposalAccept, { id: byLead.id }, lead);
  expect(getMemory(byLead.id)?.confirmed).toBe(0);
  const byPerson = propose({ projectId: project.id, taskId: other.id, author: 'Researcher', kind: 'note', title: 'Cache rule', body: 'b' });
  run(proposalAccept, { id: byPerson.id }, operator);
  expect(getMemory(byPerson.id)?.confirmed).toBe(1);
});

test('the memory review of a conversation is off until a person turns it on', () => {
  expect(rememberInterval()).toBe(0);
});

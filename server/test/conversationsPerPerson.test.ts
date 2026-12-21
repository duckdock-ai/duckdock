import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, currentConversation, getConversation, getTask, listChat, listConversations, listTasks, peopleStore, searchConversations, setTask, taskThreadOf, updateConversation, type Conversation } from '../src/db.js';
import { mailbox } from '../src/chat/mailbox.js';
import { echoDecision } from '../src/people/attention.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { taskDiscuss } from '../src/tasks/taskDiscuss.js';
import { m } from '../src/platform/i18n.js';
import { dockTools } from '../src/chat/leadTools.js';
import { proposalRun } from '../src/chat/proposals.js';
import { conversationOpen, conversationUpdate } from '../src/chat/chatCommands.js';
import { mayWatch } from '../src/chat/watching.js';
import { CommandError, run, type Actor, type PersonRef } from '../src/platform/command.js';
import { present } from '../src/platform/present.shared.js';

const project = createProject({ name: 'Two people', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-two-')), base_branch: 'main', slots: 1 });
const ann: PersonRef = { id: 'person-ann', name: 'Ann', effects: ['read', 'write', 'destructive'], manage: true };
const ben: PersonRef = { id: 'person-ben', name: 'Ben', effects: ['read'], manage: false };
peopleStore.savePerson({ id: ann.id, name: ann.name, role: 'owner', created: 1, last_seen: 0, disabled: 0, pending: 0 });
peopleStore.savePerson({ id: ben.id, name: ben.name, role: 'viewer', created: 2, last_seen: 0, disabled: 0, pending: 0 });
const cal: PersonRef = { id: 'person-cal', name: 'Cal', effects: ['read', 'write'], manage: false };
peopleStore.savePerson({ id: cal.id, name: cal.name, role: 'member', created: 3, last_seen: 0, disabled: 0, pending: 0 });
const as = (person: PersonRef): Actor => ({ kind: 'operator', person });

function leadTool(conversation: Conversation, sender: PersonRef | undefined, name: string) {
  const tools = dockTools(project, { text: '', images: [], asked: true, ...(sender ? { sender } : {}) }, new AbortController().signal, conversation);
  return (args: Record<string, unknown>) => present(tools.find((one) => one.name === name), name).run(args);
}
const task = (title: string) => ({ title, description: 'From the chat.', changes_files: false, route_reason: 'It only reads.', objective: 'Answer the person.', deliver: 'An answer.', check: 'The person reads it.' });
const titled = (title: string) => listTasks().filter((one) => one.project_id === project.id && one.title === title);

test('each person has their own conversation and sees only their own and the shared ones', () => {
  const annTalk = currentConversation(project.id, ann.id);
  const benTalk = currentConversation(project.id, ben.id);
  expect(annTalk.id).not.toBe(benTalk.id);
  expect(annTalk.person_id).toBe(ann.id);
  expect(listConversations(project.id, ben.id).map((one) => one.id)).toEqual([benTalk.id]);
  expect(() => run(conversationOpen, { project_id: project.id, id: benTalk.id }, as(ann))).toThrow(m().conversationMissing);
  run(conversationUpdate, { id: annTalk.id, shared: true }, as(ann));
  expect(listConversations(project.id, ben.id).map((one) => one.id).sort()).toEqual([annTalk.id, benTalk.id].sort());
  run(conversationUpdate, { id: annTalk.id, shared: false }, as(ann));
  expect(listConversations(project.id, ben.id).map((one) => one.id)).toEqual([benTalk.id]);
});

test('only the person whose conversation it is changes it, even when it is shared', () => {
  const benTalk = currentConversation(project.id, ben.id);
  updateConversation(benTalk.id, { shared: 1 });
  expect(run(conversationOpen, { project_id: project.id, id: benTalk.id }, as(ann)).id).toBe(benTalk.id);
  expect(() => run(conversationUpdate, { id: benTalk.id, mode: 'auto' }, as(ann))).toThrow(m().conversationNotYours);
  expect(getConversation(benTalk.id)?.mode).toBe('read');
  updateConversation(benTalk.id, { shared: 0 });
  run(conversationOpen, { project_id: project.id, id: currentConversation(project.id, ann.id).id }, as(ann));
});

test('the lead acts with the rights of the person it talks to, never more', async () => {
  const benTalk = currentConversation(project.id, ben.id);
  updateConversation(benTalk.id, { mode: 'auto' });
  const said = await leadTool({ ...benTalk, mode: 'auto' }, ben, 'create_task')(task('Made for Ben'));
  expect(said).not.toContain('"id"');
  expect(titled('Made for Ben')).toHaveLength(0);
  const engine = await leadTool({ ...benTalk, mode: 'auto' }, undefined, 'create_task')(task('Made by the engine in Ben\'s chat'));
  expect(engine).not.toContain('"id"');
  expect(titled('Made by the engine in Ben\'s chat')).toHaveLength(0);
  const annTalk = currentConversation(project.id, ann.id);
  run(conversationUpdate, { id: annTalk.id, mode: 'auto' }, as(ann));
  await leadTool({ ...annTalk, mode: 'auto' }, ann, 'create_task')(task('Made for Ann'));
  expect(titled('Made for Ann')).toHaveLength(1);
});

test('Do it on a proposal runs with the rights of the person who presses it', async () => {
  const annTalk = currentConversation(project.id, ann.id);
  run(conversationUpdate, { id: annTalk.id, mode: 'read', shared: true }, as(ann));
  await leadTool({ ...annTalk, mode: 'read' }, ann, 'create_task')(task('Proposed in Ann\'s chat'));
  const card = present(listChat(annTalk.id).findLast((line) => line.role === 'proposal'), 'proposal');
  await expect(Promise.resolve().then(() => run(proposalRun, { project_id: project.id, message_id: card.id }, as(ben)))).rejects.toThrow(m().roleForbids);
  expect(titled('Proposed in Ann\'s chat')).toHaveLength(0);
});

test('Do it on a proposal in a conversation the person cannot see is refused and runs nothing', async () => {
  const annTalk = currentConversation(project.id, ann.id);
  run(conversationUpdate, { id: annTalk.id, mode: 'read', shared: false }, as(ann));
  await leadTool({ ...annTalk, mode: 'read' }, ann, 'create_task')(task('Secret plan'));
  const card = present(listChat(annTalk.id).findLast((line) => line.role === 'proposal'), 'proposal');
  await expect(Promise.resolve().then(() => run(proposalRun, { project_id: project.id, message_id: card.id }, as(cal)))).rejects.toThrow(m().chatProposalMissing);
  expect(titled('Secret plan')).toHaveLength(0);
});

test('what Do it did reaches the lead of the conversation the proposal is in, not the first lead to take a turn', async () => {
  const annTalk = currentConversation(project.id, ann.id);
  const calTalk = currentConversation(project.id, cal.id);
  run(conversationUpdate, { id: annTalk.id, mode: 'read', shared: false }, as(ann));
  await leadTool({ ...annTalk, mode: 'read' }, ann, 'create_task')(task('Ann\'s plan'));
  const card = present(listChat(annTalk.id).findLast((line) => line.role === 'proposal'), 'proposal');
  await run(proposalRun, { project_id: project.id, message_id: card.id }, as(ann));
  expect(mailbox(project.id, calTalk).join('')).not.toContain('Ann\'s plan');
  expect(mailbox(project.id, annTalk).join('')).toContain('Done: "Ann\'s plan"');
});

test('stop and discuss tells only the lead of the thread it opens', async () => {
  const annTalk = currentConversation(project.id, ann.id);
  const calTalk = currentConversation(project.id, cal.id);
  const id = run(taskCreate, { project_id: project.id, title: 'Talk it over' }, as(ann)).id;
  const { conversation_id } = run(taskDiscuss, { ids: [id] }, as(ann));
  expect(mailbox(project.id, calTalk).join('')).not.toContain('Talk it over');
  expect(mailbox(project.id, annTalk).join('')).not.toContain('Talk it over');
  const thread = present(getConversation(conversation_id), 'thread');
  expect(mailbox(project.id, thread).join('')).toContain('Talk it over');
});

test('a decision on a task reaches the conversation the task came from and its thread, nobody else', () => {
  const annTalk = currentConversation(project.id, ann.id);
  const calTalk = currentConversation(project.id, cal.id);
  const id = run(taskCreate, { project_id: project.id, title: 'Decided one' }, as(ann)).id;
  setTask(id, { conversation_id: annTalk.id }, false);
  echoDecision(present(getTask(id), 'task'), 'Accepted: "Decided one".', false);
  expect(mailbox(project.id, calTalk).join('')).not.toContain('Decided one');
  expect(mailbox(project.id, annTalk).join('')).toContain('Decided one');
  const thread = present(taskThreadOf(id, ann.id), 'thread');
  expect(mailbox(project.id, thread).join('')).toContain('Decided one');
});

test('what a person says reaches only the people who see that conversation', () => {
  const annTalk = currentConversation(project.id, ann.id);
  run(conversationUpdate, { id: annTalk.id, shared: false }, as(ann));
  const line = listChat(annTalk.id).at(-1);
  expect(mayWatch({ type: 'chat', message: line }, ann.id)).toBe(true);
  expect(mayWatch({ type: 'chat', message: line }, ben.id)).toBe(false);
  expect(mayWatch({ type: 'chat_busy', project_id: project.id, conversation_id: annTalk.id, busy: true }, ben.id)).toBe(false);
  expect(mayWatch({ type: 'task', task: {} }, ben.id)).toBe(true);
  expect(searchConversations(project.id, ben.id, 'Proposed')).toEqual([]);
});

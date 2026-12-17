import { signedBy } from '../src/people/people.ee.js';
import { afterEach, expect, test } from 'bun:test';
import { createProject, currentConversation, listChat, openConversation, updateConversation } from '../src/db.js';
import { actionCards } from '../src/chat/actionCards.js';
import { actionOf } from '../src/chat/action.shared.js';
import { onEvery, type Announced } from '../src/platform/bus.js';
import { run, type Actor } from '../src/platform/command.js';
import { taskCreate, taskMessage, taskUpdate } from '../src/tasks/taskCommands.js';
import { memorySave, memorySection } from '../src/knowledge/memoryCommands.js';
import { diagramEdit, diagramsOfTask } from '../src/knowledge/diagramCommands.js';

const project = createProject({ name: 'Shows', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const lead: Actor = { kind: 'lead', projectId: project.id, mode: 'auto' };
const operator: Actor = { kind: 'operator' };

let stop = () => {};
afterEach(() => stop());
function pointsOf(work: () => void): Announced[] {
  const seen: Announced[] = [];
  stop = onEvery((event) => { if (event.type === 'point') seen.push(event); });
  work();
  stop();
  return seen;
}

test('a task the lead agent creates is announced with the values it typed, for the screen to replay', () => {
  let id = '';
  const points = pointsOf(() => { id = run(taskCreate, { project_id: project.id, title: 'Write the release notes', description: 'From the changelog.' }, lead).id; });
  expect(points).toHaveLength(1);
  expect(points[0]).toMatchObject({ kind: 'task', id, act: 'creates', command: 'task.create', input: { title: 'Write the release notes', description: 'From the changelog.' } });
});

test('a change and instructions the lead agent writes into a task carry what it wrote', () => {
  const made = run(taskCreate, { project_id: project.id, title: 'Draft' }, operator);
  const changed = pointsOf(() => run(taskUpdate, { id: made.id, title: 'Draft the plan', description: 'Two pages.' }, lead));
  expect(changed[0]).toMatchObject({ kind: 'task', id: made.id, act: 'changes', command: 'task.update', input: { title: 'Draft the plan', description: 'Two pages.' } });
  const told = pointsOf(() => run(taskMessage, { id: made.id, text: 'Keep it short.' }, lead));
  expect(told[0]).toMatchObject({ kind: 'task', id: made.id, act: 'writes', command: 'task.message', input: { text: 'Keep it short.' } });
});

test('what a person does is not replayed to them', () => {
  expect(pointsOf(() => run(taskCreate, { project_id: project.id, title: 'Mine' }, operator))).toHaveLength(0);
});

test('a page the lead agent writes is pointed at with its title and text, and so is every later edit of it', () => {
  let id = '';
  const made = pointsOf(() => { id = run(memorySave, { project_id: project.id, kind: 'decision', title: 'Search design', body: 'Search runs on titles.' }, lead).id; });
  expect(made[0]).toMatchObject({ kind: 'page', id, act: 'creates', command: 'memory.save', input: { title: 'Search design', body: 'Search runs on titles.' } });
  const section = pointsOf(() => run(memorySection, { project_id: project.id, id, heading: 'Why', body: 'Fast enough.' }, lead));
  expect(section[0]).toMatchObject({ kind: 'page', id, act: 'changes', command: 'memory.section' });
  const drawing = run(memorySave, { project_id: project.id, kind: 'diagram', title: 'Flow', body: '' }, operator);
  const drawn = pointsOf(() => run(diagramEdit, { id: drawing.id, ops: [{ op: 'add', kind: 'block', title: 'Typed' }] }, lead));
  expect(drawn[0]).toMatchObject({ kind: 'page', id: drawing.id, act: 'changes', command: 'diagram.edit' });
});

test('every change the lead agent makes leaves a card in the conversation with what it touched', () => {
  const conversation = currentConversation(project.id, signedBy());
  const carded: Actor = { kind: 'lead', projectId: project.id, conversationId: conversation.id, mode: 'auto', did: actionCards(project.id, conversation.id, undefined) };
  const made = run(taskCreate, { project_id: project.id, title: 'Carded task' }, carded);
  const before = listChat(currentConversation(project.id, signedBy()).id).length;
  run(diagramsOfTask, { task_id: made.id }, carded);
  expect(listChat(currentConversation(project.id, signedBy()).id)).toHaveLength(before);
  const line = listChat(currentConversation(project.id, signedBy()).id).findLast((one) => one.role === 'action');
  expect(line && actionOf(line.text)).toEqual({ kind: 'task', act: 'creates', items: [{ command: 'task.create', title: 'Carded task', id: made.id }], by: '' });
});

test('changes of one turn to the same kind of thing share one card with the count, and another kind gets its own', () => {
  const conversation = openConversation(project.id, signedBy());
  const turn: Actor = { kind: 'lead', projectId: project.id, conversationId: conversation.id, mode: 'auto', did: actionCards(project.id, conversation.id, undefined) };
  const titles = ['First of ten', 'Second of ten', 'Third of ten'];
  const ids = titles.map((title) => run(taskCreate, { project_id: project.id, title }, turn).id);
  run(memorySave, { project_id: project.id, kind: 'note', title: 'One page', body: 'Alone.' }, turn);
  const cards = listChat(conversation.id).filter((one) => one.role === 'action').map((one) => actionOf(one.text));
  expect(cards.map((card) => [card?.kind, card?.items.length])).toEqual([['task', 3], ['page', 1]]);
  expect(cards[0]?.items.map((item) => item.title)).toEqual(titles);
  expect(cards[0]?.items.map((item) => item.id)).toEqual(ids);
  const next: Actor = { ...turn, did: actionCards(project.id, conversation.id, undefined) };
  run(taskCreate, { project_id: project.id, title: 'Next turn' }, next);
  expect(listChat(conversation.id).filter((one) => one.role === 'action')).toHaveLength(3);
});

test('a card in a shared conversation names the person the lead acted for', () => {
  const conversation = openConversation(project.id, signedBy());
  updateConversation(conversation.id, { shared: 1 });
  const someone = { id: 'person-sam', name: 'Sam', effects: ['read' as const, 'write' as const], manage: false };
  const turn: Actor = { kind: 'lead', projectId: project.id, conversationId: conversation.id, behalf: someone, mode: 'auto', did: actionCards(project.id, conversation.id, someone) };
  run(taskCreate, { project_id: project.id, title: 'For Sam' }, turn);
  const card = listChat(conversation.id).filter((one) => one.role === 'action').map((one) => actionOf(one.text)).at(-1);
  expect(card?.by).toBe('Sam');
});

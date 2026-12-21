import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { changeUndo } from '../src/admin/changeCommands.js';
import { settingsSet } from '../src/admin/systemCommands.js';
import { conversationMove } from '../src/chat/chatCommands.js';
import { addChat, createProject, createTask, currentConversation, currentKey, getConversation, listChat, setTask } from '../src/db.js';
import { orm } from '../src/db/connection.js';
import { changes } from '../src/db/schema/changes.js';
import { signedBy } from '../src/people/people.ee.js';
import { onEvery, type Announced } from '../src/platform/bus.js';
import { notingChange, run, type Actor, type ChangeNote } from '../src/platform/command.js';
import { taskUpdate } from '../src/tasks/taskCommands.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-undo-did-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const operator: Actor = { kind: 'operator' };
const shop = createProject({ name: 'Shop API', repo_path: join(copy, 'shop'), base_branch: 'main', slots: 1 });
const store = createProject({ name: 'Web Store', repo_path: join(copy, 'store'), base_branch: 'main', slots: 1 });

const noted = (work: () => unknown): ChangeNote => {
  const note: ChangeNote = { id: null, summary: '' };
  notingChange(note, work);
  return note;
};

test('a moved conversation comes back with its messages when the person undoes the move after looking at the old project', () => {
  const conversation = currentConversation(shop.id, signedBy());
  addChat(shop.id, 'user', 'Round the cart tax', { conversationId: conversation.id });
  const note = noted(() => run(conversationMove, { id: conversation.id, project_id: store.id }, operator));
  expect(note.summary).toBe('Moved to Web Store');
  currentConversation(shop.id, signedBy());
  const heard: Announced[] = [];
  const stop = onEvery((event) => heard.push(event));
  const undone = run(changeUndo, {}, operator);
  stop();
  expect(undone.summary).toBe('Undone: Moved to Web Store');
  const cleared = heard.flatMap((event) => (event.type === 'chat_cleared' ? [event.project_id] : []));
  expect(new Set(cleared)).toEqual(new Set([shop.id, store.id]));
  expect(undone.summary).not.toContain('Cannot undo');
  expect(getConversation(conversation.id)?.project_id).toBe(shop.id);
  expect(listChat(conversation.id).map((line) => line.project_id)).toEqual([shop.id]);
});

test('putting the introduction away is not a change of the person to undo', () => {
  const note = noted(() => run(settingsSet, { setup_later: 'on' }, operator));
  expect(note.id).toBeNull();
});

test('toggling the theme records no undoable change', () => {
  expect(noted(() => run(settingsSet, { theme: 'dark' }, operator)).id).toBeNull();
  expect(noted(() => run(settingsSet, { theme: 'light' }, operator)).id).toBeNull();
});

test('starting a task says the task was started', () => {
  const task = createTask({ project_id: shop.id, title: 'Round cart tax' });
  setTask(task.id, { status: 'backlog' });
  expect(noted(() => run(taskUpdate, { id: task.id, status: 'ready' }, operator)).summary).toBe('Started "Round cart tax"');
});

test('a move recorded with the open-conversation pointer before the fix is refused in plain words', () => {
  const conversation = currentConversation(store.id, signedBy());
  const pointer = currentKey(store.id, signedBy());
  const rows = [{ table: 'settings', key: { key: pointer }, label: pointer, before: { key: pointer, value: conversation.id }, after: null }];
  const old = orm.insert(changes).values({ created: Date.now(), command: 'conversation.move', effect: 'write', kind: 'do', by: 'operator', by_name: 'operator', rows: JSON.stringify(rows) }).returning({ id: changes.id }).get();
  expect(() => run(changeUndo, { id: old.id }, operator)).toThrow('This change was recorded before a fix and can\'t be undone. Nothing was changed.');
});

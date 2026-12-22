import { afterAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { createProject, currentConversation, listChat, listTasks, openConversation, updateConversation } from '../src/db.js';
import { signedBy } from '../src/people/people.ee.js';
import { dockTools } from '../src/chat/leadTools.js';
import { proposalOf } from '../src/chat/proposal.shared.js';
import { proposalRun, proposeChange } from '../src/chat/proposals.js';
import { CommandError, run } from '../src/platform/command.js';
import { present } from '../src/platform/present.shared.js';
import { scratch } from './kit/temp.js';
import { fakeRequestCheck } from './kit/requestCheck.js';

const requestCheck = fakeRequestCheck(() => 'yes');
afterAll(() => requestCheck.stop());

const home = createProject({ name: 'Home', repo_path: scratch('choice-home'), base_branch: 'main', slots: 1 });
const other = createProject({ name: 'Other', repo_path: scratch('choice-other'), base_branch: 'main', slots: 1 });
const operator = { kind: 'operator' as const };
const ASKED = 'make a task in Other to add the totals';
const task = (title: string, extra: Record<string, unknown> = {}) => ({ title, description: 'From the chat.', changes_files: false, route_reason: 'It only reads.', objective: 'Answer the person.', deliver: 'An answer.', check: 'The person reads it.', ...extra });

function createTask(said: string) {
  const conversation = openConversation(home.id, signedBy());
  updateConversation(conversation.id, { mode: 'read' });
  const tools = dockTools(home, { text: said, images: [], asked: true }, new AbortController().signal, { ...conversation, mode: 'read' });
  return (args: Record<string, unknown>) => present(tools.find((one) => one.name === 'create_task'), 'create_task').run(args);
}
const cards = () => listChat(currentConversation(home.id, signedBy()).id).filter((line) => line.role === 'proposal');
const titled = (title: string) => listTasks().filter((one) => one.title === title);

test('the same change proposed again in a turn replaces itself on the card', async () => {
  const call = createTask(ASKED);
  await call(task('Add the totals', { project: 'Other', person_asked: ASKED, description: 'First try.' }));
  const said = await call(task('Add the totals', { project: 'Other', person_asked: ASKED, description: 'Second try.' }));
  const card = proposalOf(present(cards().at(-1), 'card').text);
  expect(card?.items.map((one) => one.shown)).toEqual(['Second try.']);
  expect(String(said)).toContain('do not call it again');
});

test('two changes of one command with no title of their own stay two changes on the card', () => {
  const place = { projectId: home.id, conversationId: openConversation(home.id, signedBy()).id, turn: {} };
  const autonomy = (id: string) => ({ command: 'task.set_autonomy', title: 'task.set_autonomy', shown: `id: ${id}`, input: { id, autonomy: 'autonomous' } });
  proposeChange(place, autonomy('A'));
  proposeChange(place, autonomy('B'));
  proposeChange(place, autonomy('A'));
  const card = proposalOf(present(listChat(place.conversationId).filter((line) => line.role === 'proposal').at(-1), 'card').text);
  expect(card?.items.map((one) => one.input.id)).toEqual(['A', 'B']);
});

test('Do it runs only the changes the person kept', async () => {
  const call = createTask('two tasks please');
  await call(task('Keep me'));
  await call(task('Leave me'));
  const line = present(cards().at(-1), 'card');
  await run(proposalRun, { project_id: home.id, message_id: line.id, skip: [1] }, operator);
  expect(titled('Keep me')).toHaveLength(1);
  expect(titled('Leave me')).toHaveLength(0);
  const done = proposalOf(present(listChat(currentConversation(home.id, signedBy()).id).find((one) => one.id === line.id), 'card').text)?.done;
  expect(done?.results.map((one) => one.skipped === true)).toEqual([false, true]);
});

test('a card with every change left out does not run', async () => {
  const call = createTask('one more');
  await call(task('Alone'));
  const line = present(cards().at(-1), 'card');
  await expect(Promise.resolve().then(() => run(proposalRun, { project_id: home.id, message_id: line.id, skip: [0] }, operator))).rejects.toBeInstanceOf(CommandError);
  expect(titled('Alone')).toHaveLength(0);
});

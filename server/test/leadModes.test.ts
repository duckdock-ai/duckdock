import { currentConversation } from '../src/db.js';
import { signedBy } from '../src/people/people.ee.js';
import { afterAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { createProject, listChat, listTasks, openConversation, updateConversation, type Conversation } from '../src/db.js';
import { dockTools } from '../src/chat/leadTools.js';
import { proposalOf } from '../src/chat/proposal.shared.js';
import { proposalRun } from '../src/chat/proposals.js';
import { actionOf } from '../src/chat/action.shared.js';
import { CommandError, run, type LeadMode } from '../src/platform/command.js';
import { present } from '../src/platform/present.shared.js';
import { scratch } from './kit/temp.js';
import { fakeRequestCheck } from './kit/requestCheck.js';

const repo = scratch('modes');
const project = createProject({ name: 'Modes', repo_path: repo, base_branch: 'main', slots: 1 });
const operator = { kind: 'operator' as const };
const WISH = 'would be nice';
const UNREADABLE = 'when you can';
const check = fakeRequestCheck((words) => (words.includes(UNREADABLE) ? 'fails' : words.includes(WISH) ? 'no' : 'yes'));
afterAll(() => check.stop());

function conversationIn(mode?: LeadMode): Conversation {
  const conversation = openConversation(project.id, signedBy());
  if (mode) updateConversation(conversation.id, { mode });
  return { ...conversation, mode: mode ?? conversation.mode };
}
function leadTool(conversation: Conversation, name: string, said = '') {
  const turn = { text: said, images: [], asked: true };
  const tools = dockTools(project, turn, new AbortController().signal, conversation);
  return (args: Record<string, unknown>) => present(tools.find((one) => one.name === name), name).run(args);
}
const titled = (title: string) => listTasks().filter((one) => one.project_id === project.id && one.title === title);
const proposals = () => listChat(currentConversation(project.id, signedBy()).id).filter((line) => line.role === 'proposal');
const task = (title: string) => ({ title, description: 'From the chat.', changes_files: false, route_reason: 'It only reads.', objective: 'Answer the person.', deliver: 'An answer.', check: 'The person reads it.' });

test('a new conversation starts in Discuss, where the lead only reads and proposes', () => {
  expect(openConversation(project.id, signedBy()).mode).toBe('read');
});

test('in Discuss the changes of one turn come as one proposal and nothing is done', async () => {
  const createTask = leadTool(conversationIn('read'), 'create_task');
  const said = await createTask(task('Fix the header'));
  await createTask(task('Fix the footer'));
  expect(said).toContain('Do it');
  expect(titled('Fix the header')).toHaveLength(0);
  const shown = proposals();
  expect(shown).toHaveLength(1);
  const proposal = proposalOf(present(shown[0], 'proposal').text);
  expect(proposal?.items.map((item) => item.title)).toEqual(['Fix the header', 'Fix the footer']);
  expect(proposal?.done).toBeNull();
});

test('Do it runs the proposal once and leaves a card for what it did', async () => {
  const line = present(proposals().at(-1), 'proposal');
  await run(proposalRun, { project_id: project.id, message_id: line.id }, operator);
  expect(titled('Fix the header')).toHaveLength(1);
  expect(titled('Fix the footer')).toHaveLength(1);
  expect(titled('Fix the header')[0]?.status).toBe('backlog');
  const after = proposalOf(present(listChat(currentConversation(project.id, signedBy()).id).find((one) => one.id === line.id), 'line').text);
  expect(after?.done?.results.every((result) => result.ok)).toBe(true);
  expect(listChat(currentConversation(project.id, signedBy()).id).filter((one) => one.role === 'action').map((one) => actionOf(one.text)?.items.map((item) => item.title))).toEqual([['Fix the header', 'Fix the footer']]);
  await expect(Promise.resolve().then(() => run(proposalRun, { project_id: project.id, message_id: line.id }, operator))).rejects.toBeInstanceOf(CommandError);
  expect(titled('Fix the header')).toHaveLength(1);
});

test('in Plan a change is not made: the lead is told to propose it as a draft', async () => {
  const said = await leadTool(conversationIn('ask'), 'create_task')(task('Plan only'));
  expect(said).toContain('draft');
  expect(titled('Plan only')).toHaveLength(0);
});

test('in Do the lead acts', async () => {
  await leadTool(conversationIn('auto'), 'create_task')(task('Done at once'));
  expect(titled('Done at once')).toHaveLength(1);
  expect(titled('Done at once')[0]?.status).toBe('backlog');
});

const ASKED = 'Create a task for the broken header, please. It shows two logos.';

test('in Discuss a task the person asks for is created in the backlog, with no proposal card', async () => {
  const before = proposals().length;
  const said = await leadTool(conversationIn('read'), 'create_task', ASKED)({ ...task('Broken header'), person_asked: 'create a task for the broken header' });
  expect(said).not.toContain('Do it');
  expect(titled('Broken header')).toHaveLength(1);
  expect(titled('Broken header')[0]?.status).toBe('backlog');
  expect(proposals()).toHaveLength(before);
});

test('words the person did not write are not a request: the change goes on a card and the lead is told why', async () => {
  const said = await leadTool(conversationIn('read'), 'create_task', ASKED)({ ...task('Not asked'), person_asked: 'create a task for the footer' });
  expect(said).toContain('is not in the person\'s message');
  expect(said).toContain('Do it');
  expect(titled('Not asked')).toHaveLength(0);
});

test('in Plan a change the person asks for is made too', async () => {
  await leadTool(conversationIn('ask'), 'create_task', 'create a task for the login page')({ ...task('Login page'), person_asked: 'create a task for the login page' });
  expect(titled('Login page')).toHaveLength(1);
  expect(titled('Login page')[0]?.status).toBe('backlog');
});

const WISHED = 'Something like the @daily shortcuts would be nice in our cron parser, with tests. Anything I am missing?';

test('in Discuss words that only describe a wish are not a request: the change goes on the card and the lead is told why', async () => {
  const before = proposals().length;
  const said = await leadTool(conversationIn('read'), 'create_task', WISHED)({ ...task('Daily shortcuts'), person_asked: 'Something like the @daily shortcuts would be nice in our cron parser' });
  expect(said).toContain('does not ask you to make or do something now');
  expect(said).toContain('Do it');
  expect(titled('Daily shortcuts')).toHaveLength(0);
  expect(proposals().length).toBe(before + 1);
});

test('in Discuss a request that cannot be checked waits on the card, and the lead is told so', async () => {
  const said = await leadTool(conversationIn('read'), 'create_task', 'Add a footer when you can.')({ ...task('Footer'), person_asked: 'Add a footer when you can' });
  expect(said).toContain('could not check');
  expect(titled('Footer')).toHaveLength(0);
});

test('the words of one request are checked once for every task of its chain', async () => {
  const chain = 'add a due date, sort by it, then show it on the card';
  const createTask = leadTool(conversationIn('read'), 'create_task', chain);
  const before = check.quoted.length;
  for (const title of ['Due date', 'Sort by due date', 'Due date on the card']) await createTask({ ...task(title), person_asked: chain });
  expect(check.quoted.length).toBe(before + 1);
  expect(['Due date', 'Sort by due date', 'Due date on the card'].map((title) => titled(title).length)).toEqual([1, 1, 1]);
});

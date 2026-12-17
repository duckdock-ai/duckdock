import { currentConversation } from '../src/db.js';
import { signedBy } from '../src/people/people.ee.js';
import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, listChat, listTasks, openConversation, updateConversation, type Conversation } from '../src/db.js';
import { dockTools } from '../src/chat/leadTools.js';
import { proposalOf } from '../src/chat/proposal.shared.js';
import { proposalRun } from '../src/chat/proposals.js';
import { actionOf } from '../src/chat/action.shared.js';
import { CommandError, run, type LeadMode } from '../src/platform/command.js';
import { present } from '../src/platform/present.shared.js';

const repo = mkdtempSync(join(tmpdir(), 'duckdock-modes-'));
const project = createProject({ name: 'Modes', repo_path: repo, base_branch: 'main', slots: 1 });
const operator = { kind: 'operator' as const };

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
const task = (title: string) => ({ title, description: 'From the chat.', changes_files: false, route_reason: 'It only reads.' });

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

test('in Discuss the lead\'s own idea in the same turn still goes on a card', async () => {
  const conversation = conversationIn('read');
  const createTask = leadTool(conversation, 'create_task', ASKED);
  await createTask({ ...task('Header asked'), person_asked: 'Create a task for the broken header' });
  const said = await createTask(task('Footer idea'));
  expect(said).toContain('Do it');
  expect(said).toContain('person_asked');
  expect(titled('Header asked')).toHaveLength(1);
  expect(titled('Footer idea')).toHaveLength(0);
});

test('words the person did not write are not a request: the change goes on a card and the lead is told why', async () => {
  const said = await leadTool(conversationIn('read'), 'create_task', ASKED)({ ...task('Not asked'), person_asked: 'create a task for the footer' });
  expect(said).toContain('is not in the person\'s message');
  expect(said).toContain('Do it');
  expect(titled('Not asked')).toHaveLength(0);
});

test('in Discuss "start it" starts the task the person points to', async () => {
  const conversation = conversationIn('read');
  await leadTool(conversation, 'create_task', ASKED)({ ...task('Start me'), person_asked: 'create a task for the broken header' });
  const made = present(titled('Start me')[0], 'task');
  await leadTool(conversation, 'update_task', 'Start it')({ id: made.id, status: 'ready', person_asked: 'start it' });
  expect(titled('Start me')[0]?.status).not.toBe('backlog');
});

test('in Plan a change the person asks for is made too', async () => {
  await leadTool(conversationIn('ask'), 'create_task', 'create a task for the login page')({ ...task('Login page'), person_asked: 'create a task for the login page' });
  expect(titled('Login page')).toHaveLength(1);
  expect(titled('Login page')[0]?.status).toBe('backlog');
});

test('in Do the tools take no person_asked: the lead acts anyway', () => {
  const conversation = conversationIn('auto');
  const tools = dockTools(project, { text: '', images: [] }, new AbortController().signal, conversation);
  expect(JSON.stringify(present(tools.find((one) => one.name === 'create_task'), 'create_task').inputSchema)).not.toContain('person_asked');
});

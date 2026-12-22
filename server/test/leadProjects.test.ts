import { afterAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { createProject, currentConversation, listChat, listTasks, openConversation, updateConversation, type Conversation } from '../src/db.js';
import { signedBy } from '../src/people/people.ee.js';
import { dockTools } from '../src/chat/leadTools.js';
import { leadGuard } from '../src/chat/chat.js';
import { actionOf } from '../src/chat/action.shared.js';
import { proposalOf } from '../src/chat/proposal.shared.js';
import type { LeadMode } from '../src/platform/command.js';
import { present } from '../src/platform/present.shared.js';
import { scratch } from './kit/temp.js';
import { fakeRequestCheck } from './kit/requestCheck.js';

const requestCheck = fakeRequestCheck(() => 'yes');
afterAll(() => requestCheck.stop());

const folder = (name: string) => scratch(name);
const server = createProject({ name: 'Server', repo_path: folder('server'), base_branch: 'main', slots: 1 });
const web = createProject({ name: 'Web', repo_path: folder('web'), base_branch: 'main', slots: 1 });
const task = (title: string) => ({ title, description: 'From the chat.', changes_files: true, route_reason: 'It changes code.', objective: 'Show the change.', deliver: 'A change to the code.', write_scope: 'src/', check: 'bun test passes.' });

function conversationIn(mode: LeadMode): Conversation {
  const conversation = openConversation(server.id, signedBy());
  updateConversation(conversation.id, { mode });
  return { ...conversation, mode };
}
function leadTool(conversation: Conversation, name: string, said = '') {
  const tools = dockTools(server, { text: said, images: [], asked: true }, new AbortController().signal, conversation);
  return (args: Record<string, unknown>) => present(tools.find((one) => one.name === name), name).run(args);
}
const titled = (title: string) => listTasks().filter((one) => one.title === title);
const lines = (role: string) => listChat(currentConversation(server.id, signedBy()).id).filter((line) => line.role === role);

test('the lead creates a task in another project by its name, and the card names that project', async () => {
  await leadTool(conversationIn('auto'), 'create_task')({ ...task('Show the timezone'), project: 'web' });
  expect(titled('Show the timezone').map((one) => one.project_id)).toEqual([web.id]);
  const card = actionOf(present(lines('action').at(-1), 'card').text);
  expect(card?.items[0]?.project).toBe(web.id);
});

test('an unknown project is refused with the list of projects, and nothing is created', async () => {
  const said = await leadTool(conversationIn('auto'), 'create_task')({ ...task('Lost task'), project: 'mobile' });
  expect(said).toContain('Server, Web');
  expect(titled('Lost task')).toHaveLength(0);
});

test('a command without a project works in the home project; with one, in that project', async () => {
  const command = leadTool(conversationIn('auto'), 'command');
  await command({ name: 'task.create', input: { title: 'Home task', description: 'x' } });
  await command({ name: 'task.create', input: { title: 'Web task', description: 'x' }, project: 'Web' });
  expect(titled('Home task').map((one) => one.project_id)).toEqual([server.id]);
  expect(titled('Web task').map((one) => one.project_id)).toEqual([web.id]);
});

test('in Discuss a task the person asks for in another project comes as a proposal', async () => {
  const asked = 'create a task to show the timezone in web';
  const said = await leadTool(conversationIn('read'), 'create_task', asked)({ ...task('Web timezone'), project: 'Web', person_asked: asked });
  expect(said).toContain('Do it');
  expect(titled('Web timezone')).toHaveLength(0);
  expect(proposalOf(present(lines('proposal').at(-1), 'proposal').text)?.items[0]?.input.project_id).toBe(web.id);
});

test('the lead reads the folder of every project and nothing outside them', async () => {
  const guard = present(leadGuard(server), 'guard');
  expect((await guard('Read', { file_path: join(web.repo_path, 'src/app.ts') }, false)).allow).toBe(true);
  expect((await guard('Read', { file_path: join(folder('elsewhere'), 'x.ts') }, false)).allow).toBe(false);
});

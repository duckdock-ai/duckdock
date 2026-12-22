import { signedBy } from '../src/people/people.ee.js';
import { expect, mock, test } from 'bun:test';
import * as sdk from '@anthropic-ai/claude-agent-sdk';
import { listingModels } from './kit/claudeModels.js';
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { claudeCodeConnection } from './kit/connections.js';
import { untilIdle } from './kit/wait.js';

claudeCodeConnection();

const prompts: string[] = [];
const textOf = (message: SDKUserMessage | undefined): string => {
  const content = message?.message.content;
  if (!Array.isArray(content)) return typeof content === 'string' ? content : '';
  return content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
};
function fakeQuery({ prompt }: { prompt: AsyncIterable<SDKUserMessage> }) {
  const turn = (async function* () {
    const first = await prompt[Symbol.asyncIterator]().next();
    prompts.push(first.done ? '' : textOf(first.value));
    yield { type: 'system', subtype: 'init', session_id: 'inputs-session' };
    yield { type: 'result', subtype: 'success', is_error: false, result: 'ok', duration_ms: 1, usage: { input_tokens: 1, output_tokens: 1 } };
  })();
  return Object.assign(turn, { interrupt: async () => undefined, getContextUsage: async () => undefined });
}
mock.module('@anthropic-ai/claude-agent-sdk', () => ({ ...sdk, query: listingModels(fakeQuery) }));

const { admitInput, changeInputs, createProject, currentConversation, inputOf, listChat, newId } = await import('../src/db.js');
const { claudeLeadReady } = await import('./kit/lead.js');
claudeLeadReady();
const { CHAT_QUEUE_MAX, chatBusy, chatHeld, chatQueue } = await import('../src/chat/chat.js');
const { recoverChatInputs } = await import('../src/chat/chatRecovery.js');
const { chatResolveUnknown, chatSend } = await import('../src/chat/chatCommands.js');
const { CommandError, run } = await import('../src/platform/command.js');
const { m } = await import('../src/platform/i18n.js');

const operator = { kind: 'operator' } as const;
type Project = ReturnType<typeof createProject>;
const fresh = (name: string) => createProject({ name, repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const idle = async (project: Project) => { await Promise.resolve(); await untilIdle(() => chatBusy(currentConversation(project.id, signedBy()).id), 'the chat to be idle'); };

function admitted(project: Project, text: string, { asked = true, started = false } = {}): string {
  const id = newId();
  admitInput({ id, project_id: project.id, conversation_id: currentConversation(project.id, signedBy()).id, request_id: newId(), sender: '', digest: text, payload: JSON.stringify({ text, names: [], ...(asked ? { asked: true, uuid: newId() } : {}) }) }, null);
  if (started) changeInputs([id], { status: 'started' });
  return id;
}

function cutByRestart(name: string) {
  const project = fresh(name);
  const cut = admitted(project, 'Make three tasks for the release', { started: true });
  ['first', 'second', 'third'].forEach((text) => admitted(project, text));
  const before = prompts.length;
  recoverChatInputs();
  return { project, cut, before };
}

const card = (project: Project) => listChat(currentConversation(project.id, signedBy()).id).find((line) => line.role === 'interrupted');
const resolve = (project: Project, inputId: string, action: 'retry' | 'drop') => run(chatResolveUnknown, { project_id: project.id, input_id: inputId, action }, operator);

test('messages queued during a turn survive a restart in order', async () => {
  const project = fresh('Survives');
  ['first', 'second', 'third'].forEach((text) => admitted(project, text));
  const before = prompts.length;
  recoverChatInputs();
  await idle(project);
  expect(prompts.slice(before)).toHaveLength(1);
  const said = prompts.at(-1) ?? '';
  expect(said.indexOf('first')).toBeLessThan(said.indexOf('second'));
  expect(said.indexOf('second')).toBeLessThan(said.indexOf('third'));
  expect(chatQueue(currentConversation(project.id, signedBy()).id)).toEqual([]);
});

test('a started turn becomes unknown after a restart and nothing runs', async () => {
  const { project, cut, before } = cutByRestart('Unknown');
  await idle(project);
  expect(inputOf(cut)?.status).toBe('unknown');
  expect(prompts.length).toBe(before);
  expect(card(project)?.text).toContain(cut);
  expect(chatQueue(currentConversation(project.id, signedBy()).id).map((q) => q.text)).toEqual(['first', 'second', 'third']);
});

test('the queue does not move while a conversation has an unknown turn', async () => {
  const { project, before } = cutByRestart('Held');
  await run(chatSend, { project_id: project.id, request_id: 'later', text: 'one more' }, operator);
  await idle(project);
  expect(prompts.length).toBe(before);
  expect(chatHeld(currentConversation(project.id, signedBy()).id)).toBe(true);
  expect(chatQueue(currentConversation(project.id, signedBy()).id).map((q) => q.text)).toEqual(['first', 'second', 'third', 'one more']);
});

test('run again puts the interrupted message first and marks it interrupted for the agent', async () => {
  const { project, cut, before } = cutByRestart('Run again');
  resolve(project, cut, 'retry');
  await idle(project);
  expect(prompts.length).toBe(before + 1);
  const said = prompts.at(-1) ?? '';
  expect(said).toContain(m().leadTurnInterrupted);
  expect(said.indexOf('Make three tasks for the release')).toBeLessThan(said.indexOf('first'));
  expect(card(project)?.outcome).toBe('retried');
});

test("don't run drops it and the queue moves on", async () => {
  const { project, cut, before } = cutByRestart('Do not run');
  resolve(project, cut, 'drop');
  await idle(project);
  expect(inputOf(cut)?.status).toBe('dropped');
  expect(prompts.length).toBe(before + 1);
  expect(prompts.at(-1)).not.toContain('Make three tasks for the release');
  expect(prompts.at(-1)).toContain('third');
  expect(card(project)?.outcome).toBe('dropped');
});

test('the same request id and text is accepted once', async () => {
  const { project } = cutByRestart('Once');
  const send = { project_id: project.id, request_id: 'same', text: 'only once' };
  await run(chatSend, send, operator);
  await run(chatSend, send, operator);
  expect(chatQueue(currentConversation(project.id, signedBy()).id).filter((q) => q.text === 'only once')).toHaveLength(1);
});

test('the same request id with other text is a conflict', async () => {
  const { project } = cutByRestart('Conflict');
  await run(chatSend, { project_id: project.id, request_id: 'same', text: 'one text' }, operator);
  await expect(run(chatSend, { project_id: project.id, request_id: 'same', text: 'another text' }, operator)).rejects.toThrow(new CommandError('conflict', m().messageAlreadySent));
});

test('an engine nudge cut by a restart is dropped, not unknown', async () => {
  const project = fresh('Nudge');
  const nudge = admitted(project, 'tasks wait for you', { asked: false, started: true });
  recoverChatInputs();
  await idle(project);
  expect(inputOf(nudge)?.status).toBe('dropped');
  expect(card(project)).toBeUndefined();
  expect(chatHeld(currentConversation(project.id, signedBy()).id)).toBe(false);
});

test(`more than ${CHAT_QUEUE_MAX} queued messages are refused`, async () => {
  const { project } = cutByRestart('Full');
  for (let i = chatQueue(currentConversation(project.id, signedBy()).id).length; i < CHAT_QUEUE_MAX; i += 1) await run(chatSend, { project_id: project.id, request_id: `fill-${i}`, text: `message ${i}` }, operator);
  await expect(run(chatSend, { project_id: project.id, request_id: 'over', text: 'one too many' }, operator)).rejects.toThrow(new CommandError('conflict', m().chatQueueFull(CHAT_QUEUE_MAX)));
});

test('two windows resolving the same unknown: the second is a conflict', async () => {
  const { project, cut } = cutByRestart('Two windows');
  resolve(project, cut, 'drop');
  expect(() => resolve(project, cut, 'retry')).toThrow(new CommandError('conflict', m().cutTurnDecided));
  await idle(project);
});

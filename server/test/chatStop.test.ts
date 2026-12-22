import { signedBy } from '../src/people/people.ee.js';
import { expect, mock, test } from 'bun:test';
import * as sdk from '@anthropic-ai/claude-agent-sdk';
import { listingModels } from './kit/claudeModels.js';
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { claudeCodeConnection } from './kit/connections.js';
import { untilIdle } from './kit/wait.js';

claudeCodeConnection();

const PARTIAL = 'Here is the first half of a long answer';
const prompts: string[] = [];
let streaming: () => void = () => undefined;
let streamed = new Promise<void>((resolve) => { streaming = resolve; });
const LONG = 'Write a long answer';

const textOf = (message: SDKUserMessage | undefined): string => {
  const content = message?.message.content;
  if (!Array.isArray(content)) return typeof content === 'string' ? content : '';
  return content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
};

function fakeQuery({ prompt }: { prompt: AsyncIterable<SDKUserMessage> }) {
  let interrupt: () => void = () => undefined;
  const interrupted = new Promise<void>((resolve) => { interrupt = resolve; });
  const turn = (async function* () {
    const first = await prompt[Symbol.asyncIterator]().next();
    prompts.push(first.done ? '' : textOf(first.value));
    yield { type: 'system', subtype: 'init', session_id: 'stopped-session' };
    if (prompts.at(-1)?.endsWith(LONG)) {
      yield { type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: PARTIAL } } };
      streaming();
      await interrupted;
      yield { type: 'result', subtype: 'error_during_execution', is_error: true, duration_ms: 1, usage: { input_tokens: 1, output_tokens: 1 } };
      return;
    }
    yield { type: 'result', subtype: 'success', is_error: false, result: 'ok', duration_ms: 1, usage: { input_tokens: 1, output_tokens: 1 } };
  })();
  return Object.assign(turn, { interrupt: async () => interrupt(), getContextUsage: async () => undefined });
}
mock.module('@anthropic-ai/claude-agent-sdk', () => ({ ...sdk, query: listingModels(fakeQuery) }));

const { admitInput, createProject, currentConversation, listChat } = await import('../src/db.js');
const { claudeLeadReady } = await import('./kit/lead.js');
claudeLeadReady();
const { chatBusy, chatQueue, sendChat } = await import('../src/chat/chat.js');
const { chatSendNow, chatStop } = await import('../src/chat/chatCommands.js');
const { run } = await import('../src/platform/command.js');
const { onAnnounced } = await import('../src/platform/bus.js');

const project = createProject({ name: 'Stop', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const picture = { type: 'image/png', data: 'iVBORw0KGgo=' };
const operator = { kind: 'operator' } as const;
const sendNowProject = createProject({ name: 'Send now', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const idle = async () => { await untilIdle(() => chatBusy(currentConversation(project.id, signedBy()).id), 'the chat to be idle'); };

test('Stop keeps what the lead wrote, gives the queued messages back and runs nothing by itself', async () => {
  sendChat(project.id, LONG);
  await streamed;
  sendChat(project.id, 'Also mention the tests', { images: [picture] });
  admitInput({ id: 'service-nudge', project_id: project.id, conversation_id: currentConversation(project.id, signedBy()).id, request_id: 'engine:nudge', sender: '', digest: '', payload: JSON.stringify({ text: 'a service nudge', names: [] }) }, null);
  const returned: unknown[] = [];
  const stop = onAnnounced({ chat_returned: (event) => { if (event.project_id === project.id) returned.push(event); } });
  run(chatStop, { project_id: project.id }, operator);
  stop();
  await idle();
  expect(returned).toEqual([{ type: 'chat_returned', project_id: project.id, conversation_id: currentConversation(project.id, signedBy()).id, person: null, items: [{ text: 'Also mention the tests', images: [{ ...picture, name: expect.any(String) }] }] }]);
  expect(chatQueue(currentConversation(project.id, signedBy()).id)).toEqual([]);
  expect(prompts).toHaveLength(1);
  const said = listChat(currentConversation(project.id, signedBy()).id).map((line) => [line.role, line.text]);
  expect(said).toContainEqual(['agent', PARTIAL]);
  expect(said.findIndex(([role, text]) => role === 'agent' && text === PARTIAL)).toBeLessThan(said.findIndex(([role]) => role === 'system'));
  sendChat(project.id, 'Go on');
  await idle();
  expect(prompts[1]).toContain(PARTIAL);
});

test('Send now keeps what the lead wrote as cut short and starts the next turn with the new message', async () => {
  streamed = new Promise<void>((resolve) => { streaming = resolve; });
  const before = prompts.length;
  sendChat(sendNowProject.id, LONG);
  await streamed;
  sendChat(sendNowProject.id, 'Make it short instead');
  run(chatSendNow, { project_id: sendNowProject.id }, operator);
  await untilIdle(() => chatBusy(currentConversation(sendNowProject.id, signedBy()).id), 'the chat to be idle');
  const said = listChat(currentConversation(sendNowProject.id, signedBy()).id).map((line) => [line.role, line.text]);
  expect(said).toContainEqual(['agent', PARTIAL]);
  expect(said.findIndex(([role, text]) => role === 'agent' && text === PARTIAL)).toBeLessThan(said.findIndex(([role, text]) => role === 'user' && text === 'Make it short instead'));
  expect(prompts).toHaveLength(before + 2);
  expect(prompts.at(-1)).toContain(PARTIAL);
  expect(prompts.at(-1)).toContain('Make it short instead');
});

test('Stop before the lead has started its runtime ends the turn without running it', async () => {
  const early = createProject({ name: 'Stop early', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
  const before = prompts.length;
  sendChat(early.id, 'Never mind');
  run(chatStop, { project_id: early.id }, operator);
  await untilIdle(() => chatBusy(currentConversation(early.id, signedBy()).id), 'the chat to be idle');
  expect(prompts).toHaveLength(before);
  expect(listChat(currentConversation(early.id, signedBy()).id).map((line) => line.role)).toEqual(['user', 'system']);
});

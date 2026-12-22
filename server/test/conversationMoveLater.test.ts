import { signedBy } from '../src/people/people.ee.js';
import { expect, mock, test } from 'bun:test';
import * as sdk from '@anthropic-ai/claude-agent-sdk';
import { listingModels } from './kit/claudeModels.js';
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { claudeCodeConnection } from './kit/connections.js';
import { untilIdle } from './kit/wait.js';

claudeCodeConnection();

let streaming: () => void = () => undefined;
let streamed = new Promise<void>((resolve) => { streaming = resolve; });
let finish: () => void = () => undefined;

function fakeQuery({ prompt }: { prompt: AsyncIterable<SDKUserMessage> }) {
  const turn = (async function* () {
    await prompt[Symbol.asyncIterator]().next();
    yield { type: 'system', subtype: 'init', session_id: 'moving-session' };
    yield { type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Thinking about invoices' } } };
    const finished = new Promise<void>((resolve) => { finish = resolve; });
    streaming();
    await finished;
    yield { type: 'result', subtype: 'success', is_error: false, result: 'ok', duration_ms: 1, usage: { input_tokens: 1, output_tokens: 1 } };
  })();
  return Object.assign(turn, { interrupt: async () => finish(), getContextUsage: async () => undefined });
}
mock.module('@anthropic-ai/claude-agent-sdk', () => ({ ...sdk, query: listingModels(fakeQuery) }));

const { createProject, currentConversation, deleteProject, getConversation, listChat } = await import('../src/db.js');
const { claudeLeadReady } = await import('./kit/lead.js');
claudeLeadReady();
const { chatBusy, sendChat } = await import('../src/chat/chat.js');
const { conversationMove } = await import('../src/chat/chatCommands.js');
const { changeUndo } = await import('../src/admin/changeCommands.js');
const { run } = await import('../src/platform/command.js');

const operator = { kind: 'operator' } as const;
const idle = async (id: string) => { await untilIdle(() => chatBusy(id), 'the chat to be idle'); };

async function answering(projectId: string): Promise<string> {
  streamed = new Promise<void>((resolve) => { streaming = resolve; });
  sendChat(projectId, 'How are invoices numbered?');
  await streamed;
  return currentConversation(projectId, signedBy()).id;
}

test('a move asked during an answer runs when the answer ends, as a change the person can undo', async () => {
  const from = createProject({ name: 'Shop', repo_path: '/nowhere/shop', base_branch: 'main', slots: 1 });
  const to = createProject({ name: 'Billing', repo_path: '/nowhere/billing', base_branch: 'main', slots: 1 });
  const id = await answering(from.id);
  expect(run(conversationMove, { id, project_id: to.id }, operator)).toEqual({ moved: 'after', project_id: to.id });
  expect(getConversation(id)?.project_id).toBe(from.id);
  finish();
  await idle(id);
  expect(getConversation(id)?.project_id).toBe(to.id);
  expect(run(changeUndo, {}, operator).summary).toBe('Undone: Moved to Billing');
  expect(getConversation(id)?.project_id).toBe(from.id);
});

test('a move that can no longer run after the answer says so in the conversation', async () => {
  const from = createProject({ name: 'Store', repo_path: '/nowhere/store', base_branch: 'main', slots: 1 });
  const gone = createProject({ name: 'Gone', repo_path: '/nowhere/gone', base_branch: 'main', slots: 1 });
  const id = await answering(from.id);
  run(conversationMove, { id, project_id: gone.id }, operator);
  deleteProject(gone.id);
  finish();
  await idle(id);
  expect(getConversation(id)?.project_id).toBe(from.id);
  expect(listChat(id).filter((line) => line.role === 'system').map((line) => line.text).join('\n')).toContain('conversation.move');
});

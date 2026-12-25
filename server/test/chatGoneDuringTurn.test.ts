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

function fakeQuery({ prompt }: { prompt: AsyncIterable<SDKUserMessage> }) {
  let interrupt: () => void = () => undefined;
  const interrupted = new Promise<void>((resolve) => { interrupt = resolve; });
  const turn = (async function* () {
    await prompt[Symbol.asyncIterator]().next();
    yield { type: 'system', subtype: 'init', session_id: 'gone-session' };
    yield { type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Half of an answer' } } };
    streaming();
    await interrupted;
    yield { type: 'result', subtype: 'error_during_execution', is_error: true, duration_ms: 1, usage: { input_tokens: 1, output_tokens: 1 } };
  })();
  return Object.assign(turn, { interrupt: async () => interrupt(), getContextUsage: async () => undefined });
}
mock.module('@anthropic-ai/claude-agent-sdk', () => ({ ...sdk, query: listingModels(fakeQuery) }));

const { addChat, createProject, currentConversation, getConversation, getProject } = await import('../src/db.js');
const { claudeLeadReady } = await import('./kit/lead.js');
claudeLeadReady();
const { chatBusy, sendChat, stopProjectChats } = await import('../src/chat/chat.js');
const { conversationDelete } = await import('../src/chat/chatCommands.js');
const { onProjectDelete, projectDelete } = await import('../src/projects/projectCommands.js');
onProjectDelete(stopProjectChats);
const { run } = await import('../src/platform/command.js');

const operator = { kind: 'operator' } as const;
const unhandled: unknown[] = [];
process.on('unhandledRejection', (reason) => { unhandled.push(reason); });

async function answering(projectId: string): Promise<string> {
  streamed = new Promise<void>((resolve) => { streaming = resolve; });
  sendChat(projectId, 'Explain the invoices at length');
  await streamed;
  return currentConversation(projectId, signedBy()).id;
}

test('deleting a conversation while the lead answers in it ends the answer quietly', async () => {
  const project = createProject({ name: 'Delete while answering', repo_path: '/nowhere/delete', base_branch: 'main', slots: 1 });
  const id = await answering(project.id);
  run(conversationDelete, { id }, operator);
  await untilIdle(() => chatBusy(id), 'the chat to be idle');
  expect(getConversation(id)).toBeUndefined();
  expect(unhandled).toEqual([]);
});

test('deleting a project while the lead answers in it ends the answer quietly', async () => {
  const project = createProject({ name: 'Project gone while answering', repo_path: '/nowhere/project', base_branch: 'main', slots: 1 });
  const id = await answering(project.id);
  run(projectDelete, { id: project.id }, operator);
  await untilIdle(() => chatBusy(id), 'the chat to be idle');
  expect(getProject(project.id)).toBeUndefined();
  expect(unhandled).toEqual([]);
});

test('a line for a conversation that is gone is dropped', () => {
  expect(addChat('no-project', 'system', 'late', { conversationId: 'no-conversation' })).toBeUndefined();
});

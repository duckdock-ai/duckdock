import { currentConversation } from '../src/db.js';
import { signedBy } from '../src/people/people.ee.js';
import { expect, mock, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as sdk from '@anthropic-ai/claude-agent-sdk';
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { claudeCodeConnection } from './kit/connections.js';

claudeCodeConnection();

const prompts: string[] = [];
let streaming: () => void = () => undefined;
let streamed = new Promise<void>((resolve) => { streaming = resolve; });
let release: () => void = () => undefined;
const released = () => new Promise<void>((resolve) => { release = resolve; });

const textOf = (message: SDKUserMessage | undefined): string => {
  const content = message?.message.content;
  if (!Array.isArray(content)) return typeof content === 'string' ? content : '';
  return content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
};

const USAGE = { input_tokens: 1, output_tokens: 1 };
const stream = (event: unknown) => ({ type: 'stream_event', parent_tool_use_id: null, event });
const said = (model: string, block: unknown) => ({ type: 'assistant', parent_tool_use_id: null, message: { model, content: [block] } });
const ended = (id: string, content: string, extra: { is_error?: boolean; result?: unknown } = {}) => ({ type: 'user', parent_tool_use_id: null, tool_use_result: extra.result, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, ...(extra.is_error ? { is_error: true } : {}) }] } });
const success = { type: 'result', subtype: 'success', is_error: false, result: 'ok', duration_ms: 1, usage: USAGE };
const ANSWER = ['Looking ', 'at the ', 'code.'];
const KEY = `${'sk-ant-' + 'api03-'}${'aB3dE5gH7jK9mN1pQ2rS4tU6vW8xY0zC'}`;
const SECRET_READ = `token = ${KEY}\n`;
const TODOS = [{ content: 'Read the code', status: 'completed', activeForm: 'Reading the code' }, { content: 'Fix the bug', status: 'in_progress', activeForm: 'Fixing the bug' }];

function* explored(model: string) {
  yield { type: 'system', subtype: 'init', session_id: 'parts-session', model };
  yield stream({ type: 'message_start', message: { usage: USAGE } });
  yield stream({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } });
  yield stream({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Let me look' } });
  yield said(model, { type: 'thinking', thinking: 'Let me look' });
  yield stream({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } });
  for (const piece of ANSWER) yield stream({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: piece } });
  yield said(model, { type: 'text', text: ANSWER.join('') });
  yield { type: 'system', subtype: 'api_retry', attempt: 1, max_retries: 10, retry_delay_ms: 500, error_status: 529, error: 'overloaded' };
  yield said(model, { type: 'tool_use', id: 'read-1', name: 'Read', input: { file_path: '/repo/a.ts' } });
  yield said(model, { type: 'tool_use', id: 'grep-1', name: 'Grep', input: { pattern: 'todo' } });
  yield ended('read-1', `line one\nline two\n${SECRET_READ}`);
  yield ended('grep-1', 'No such path', { is_error: true });
  yield said(model, { type: 'tool_use', id: 'plan-1', name: 'TodoWrite', input: { todos: TODOS } });
  yield ended('plan-1', 'Todos have been modified');
  yield { type: 'system', subtype: 'status', status: 'compacting' };
  yield { type: 'system', subtype: 'status', status: null };
  yield success;
}

function* tasked(model: string) {
  yield { type: 'system', subtype: 'init', session_id: 'parts-session', model };
  yield said(model, { type: 'tool_use', id: 'create-1', name: 'TaskCreate', input: { subject: 'Ship it', description: 'Release', activeForm: 'Shipping' } });
  yield ended('create-1', 'Task #7 created', { result: { task: { id: '7', subject: 'Ship it' } } });
  yield said(model, { type: 'tool_use', id: 'update-1', name: 'TaskUpdate', input: { taskId: '7', status: 'completed' } });
  yield ended('update-1', 'Updated', { result: { success: true, taskId: '7', updatedFields: ['status'] } });
  yield success;
}

const RENDER = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
function* looked(model: string) {
  yield { type: 'system', subtype: 'init', session_id: 'look-session', model };
  yield said(model, { type: 'tool_use', id: 'look-1', name: 'Read', input: { file_path: '/repo/renders/yard.png' } });
  yield { type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'look-1', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: RENDER } }] }] } };
  yield success;
}

function fakeQuery({ prompt }: { prompt: AsyncIterable<SDKUserMessage> }) {
  const turn = (async function* () {
    const first = await prompt[Symbol.asyncIterator]().next();
    const text = first.done ? '' : textOf(first.value);
    prompts.push(text);
    if (text.endsWith('Explore')) { yield* explored('claude-haiku-4-5'); return; }
    if (text.endsWith('Plan more')) { yield* tasked('claude-sonnet-4-5'); return; }
    if (text.endsWith('Look at the render')) { yield* looked('claude-haiku-4-5'); return; }
    if (text.endsWith('Fail once') && prompts.filter((one) => one.endsWith('Fail once')).length === 1) {
      yield { type: 'system', subtype: 'init', session_id: 'failing-session', model: 'claude-haiku-4-5' };
      yield { type: 'assistant', parent_tool_use_id: null, error: 'model_not_found', message: { model: '<synthetic>', content: [{ type: 'text', text: 'There is an issue with the selected model.' }] } };
      yield { type: 'result', subtype: 'error_during_execution', is_error: true, duration_ms: 1, usage: USAGE };
      return;
    }
    if (text.endsWith('Write slowly')) {
      yield { type: 'system', subtype: 'init', session_id: 'slow-session', model: 'claude-haiku-4-5' };
      yield stream({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
      yield stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: `Half of it, with ${KEY.slice(0, 20)}` } });
      yield stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: `${KEY.slice(20)} inside and more` } });
      streaming();
      await released();
    }
    yield success;
  })();
  return Object.assign(turn, { interrupt: async () => undefined, getContextUsage: async () => undefined });
}
mock.module('@anthropic-ai/claude-agent-sdk', () => ({ ...sdk, query: fakeQuery, getSessionMessages: async () => [] }));

const { createProject, listChat } = await import('../src/db.js');
const { claudeLeadReady } = await import('./kit/lead.js');
claudeLeadReady();
const { chatBusy, chatQueue, sendChat } = await import('../src/chat/chat.js');
const { liveTurnOf } = await import('../src/chat/liveTurn.js');
const { chatRetry } = await import('../src/chat/branch.js');
const { notifySave, notifySettings } = await import('../src/notify/notifyCommands.js');
const { run } = await import('../src/platform/command.js');
const { onAnnounced } = await import('../src/platform/bus.js');
const { outcomeOf } = await import('../src/chat/turnParts.shared.js');
const { planOf } = await import('../src/agents/plan.shared.js');
const { filesDir } = await import('../src/platform/files.js');

const { until, untilIdle } = await import('./kit/wait.js');
const DRAFT_WITHIN_MS = 2000;
const operator = { kind: 'operator' } as const;
const idle = async (projectId: string) => { const id = currentConversation(projectId, signedBy()).id; await untilIdle(() => chatBusy(id), 'the chat to be idle'); };
const newProject = (name: string) => createProject({ name, repo_path: '/nowhere', base_branch: 'main', slots: 1 });

test('a turn keeps thinking, text, steps with their results and the plan in order, and streams only what is new', async () => {
  const project = newProject('Parts');
  const drafts: { parts: { kind: string; delta: string }[]; status: unknown }[] = [];
  const steps: { line: number; ok: boolean; ms: number }[] = [];
  const stop = onAnnounced({
    chat_draft: (event) => { if (event.project_id === project.id) drafts.push({ parts: event.parts, status: event.status }); },
    chat_step: (event) => { if (event.project_id === project.id) steps.push({ line: event.line, ok: event.ok, ms: event.ms }); },
  });
  sendChat(project.id, 'Explore');
  await idle(project.id);
  stop();
  const lines = listChat(currentConversation(project.id, signedBy()).id);
  expect(lines.map((line) => line.role)).toEqual(['user', 'thinking', 'agent', 'tool', 'tool', 'plan', 'summary']);
  const sent = drafts.flatMap((draft) => draft.parts).filter((part) => part.kind === 'text').map((part) => part.delta).join('');
  expect(sent).toBe('Looking at the ');
  expect(drafts.flatMap((draft) => draft.parts).filter((part) => part.kind === 'thinking').map((part) => part.delta).join('')).toBe('Let me ');
  expect(drafts.some((draft) => JSON.stringify(draft.status).includes('"retry"') && JSON.stringify(draft.status).includes('overloaded'))).toBe(true);
  expect(drafts.some((draft) => JSON.stringify(draft.status).includes('"compacting"'))).toBe(true);
  const [read, grep] = lines.filter((line) => line.role === 'tool');
  expect(outcomeOf(read?.outcome ?? '')).toMatchObject({ ok: true, output: 'line one\nline two\ntoken = [hidden key]\n', cut: 0 });
  expect(outcomeOf(grep?.outcome ?? '')).toMatchObject({ ok: false, output: 'No such path' });
  expect(steps.map((step) => [step.line, step.ok])).toEqual([[read?.id ?? 0, true], [grep?.id ?? 0, false]]);
  expect(planOf(lines.find((line) => line.role === 'plan')?.text ?? '').map((item) => [item.text, item.state])).toEqual([['Read the code', 'completed'], ['Fix the bug', 'in_progress']]);
  expect(lines.some((line) => line.role === 'system')).toBe(false);
  expect(liveTurnOf(currentConversation(project.id, signedBy()).id).parts).toEqual([]);
});

test('a checklist built with task tools goes on from the last plan, and a change of model is said in the chat', async () => {
  const project = newProject('Plan');
  sendChat(project.id, 'Explore');
  await idle(project.id);
  sendChat(project.id, 'Plan more');
  await idle(project.id);
  const lines = listChat(currentConversation(project.id, signedBy()).id);
  const plans = lines.filter((line) => line.role === 'plan');
  expect(plans).toHaveLength(2);
  expect(planOf(plans[1]?.text ?? '').map((item) => [item.text, item.state])).toEqual([['Read the code', 'completed'], ['Fix the bug', 'in_progress'], ['Ship it', 'completed']]);
  const switched = lines.filter((line) => line.role === 'system').map((line) => line.text);
  expect(switched).toHaveLength(1);
  expect(switched[0]).toContain('claude-haiku-4-5');
  expect(switched[0]).toContain('claude-sonnet-4-5');
});

test('what the lead is writing can be read back after the event stream drops, and a key in it is never shown', async () => {
  const project = newProject('Catch up');
  streamed = new Promise<void>((resolve) => { streaming = resolve; });
  sendChat(project.id, 'Write slowly');
  await streamed;
  const deltas: string[] = [];
  const stop = onAnnounced({ chat_draft: (event) => { if (event.project_id === project.id) deltas.push(...event.parts.map((part) => part.delta)); } });
  const parts = await until(async () => { const now = liveTurnOf(currentConversation(project.id, signedBy()).id).parts; return now.length ? now : undefined; }, DRAFT_WITHIN_MS, 'the live text');
  stop();
  expect(deltas.join('')).not.toContain(KEY.slice(0, 20));
  expect(parts.map((part) => part.text)).toEqual(['Half of it, with [hidden key] inside and ']);
  release();
  await idle(project.id);
  expect(liveTurnOf(currentConversation(project.id, signedBy()).id).parts).toEqual([]);
});

test('a picture the lead looks at is kept on its step and served as a picture', async () => {
  const project = newProject('Look');
  sendChat(project.id, 'Look at the render');
  await idle(project.id);
  const step = listChat(currentConversation(project.id, signedBy()).id).find((line) => line.role === 'tool');
  const [kept] = outcomeOf(step?.outcome ?? '')?.images ?? [];
  expect(kept).toMatch(/^\/api\/files\/[\w-]+\.png$/);
  expect(readFileSync(join(filesDir(), (kept ?? '').split('/').at(-1) ?? '')).toString('base64')).toBe(RENDER);
});

test('a message sent for after this turn waits in the queue marked so', async () => {
  const project = newProject('After');
  streamed = new Promise<void>((resolve) => { streaming = resolve; });
  sendChat(project.id, 'Write slowly');
  await streamed;
  sendChat(project.id, 'Then check the tests', { after: true });
  sendChat(project.id, 'And this at the next step');
  expect(chatQueue(currentConversation(project.id, signedBy()).id).map((q) => [q.text, q.after])).toEqual([['Then check the tests', true], ['And this at the next step', false]]);
  release();
  await idle(project.id);
});

test('a failed answer is shown with its reason and Retry sends the same message again', async () => {
  const project = newProject('Retry');
  sendChat(project.id, 'Fail once');
  await idle(project.id);
  expect(listChat(currentConversation(project.id, signedBy()).id).map((line) => line.role)).toEqual(['user', 'failure']);
  await run(chatRetry, { project_id: project.id }, operator);
  await idle(project.id);
  expect(prompts.filter((one) => one.endsWith('Fail once'))).toHaveLength(2);
  expect(listChat(currentConversation(project.id, signedBy()).id).map((line) => [line.role, line.role === 'user' ? line.text : ''])).toEqual([['user', 'Fail once'], ['summary', '']]);
});

test('an answer that is ready is told only as a desktop notification', () => {
  const shown = run(notifySettings, {}, operator);
  expect(shown.kinds.answered).toEqual({ inbox: false, desktop: true, chat: false });
  const saved = run(notifySave, { kinds: { answered: { inbox: true, chat: true, desktop: false } } }, operator);
  expect(saved.kinds.answered).toEqual({ inbox: false, desktop: false, chat: false });
});

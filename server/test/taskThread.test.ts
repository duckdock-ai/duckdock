import { expect, mock, test } from 'bun:test';
import * as sdk from '@anthropic-ai/claude-agent-sdk';
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';

const prompts: string[] = [];
const ANSWER = 'The fee rounding is waiting for your call on half-cents.';
const USAGE = { input_tokens: 1, output_tokens: 1 };
const textOf = async (prompt: string | AsyncIterable<SDKUserMessage>): Promise<string> => {
  if (typeof prompt === 'string') return prompt;
  const first = await prompt[Symbol.asyncIterator]().next();
  const content = first.done ? '' : first.value.message.content;
  if (!Array.isArray(content)) return typeof content === 'string' ? content : '';
  return content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
};
function fakeQuery({ prompt }: { prompt: string | AsyncIterable<SDKUserMessage> }) {
  const turn = (async function* () {
    prompts.push(await textOf(prompt));
    yield { type: 'system', subtype: 'init', session_id: `thread-session-${prompts.length}`, model: 'claude-haiku-4-5' };
    yield { type: 'assistant', parent_tool_use_id: null, message: { model: 'claude-haiku-4-5', content: [{ type: 'text', text: ANSWER }] } };
    yield { type: 'result', subtype: 'success', is_error: false, result: ANSWER, duration_ms: 1, num_turns: 1, usage: USAGE };
  })();
  return Object.assign(turn, { interrupt: async () => undefined, getContextUsage: async () => undefined });
}
mock.module('@anthropic-ai/claude-agent-sdk', () => ({ ...sdk, query: fakeQuery, getSessionMessages: async () => [] }));

const { createConversation, createProject, currentConversation, getConversation, getTask, listChat, listEvents, peopleStore, setTask } = await import('../src/db.js');
const { claudeLeadReady } = await import('./leadRun.js');
claudeLeadReady();
const { chatBusy } = await import('../src/chat/chat.js');
const { chatStop } = await import('../src/chat/chatCommands.js');
const { taskTalk, taskThread } = await import('../src/chat/taskThread.js');
const { taskDetails } = await import('../src/chat/leadDesk.js');
const { taskCreate } = await import('../src/tasks/taskCommands.js');
const { CommandError, run } = await import('../src/platform/command.js');
type Actor = import('../src/platform/command.js').Actor;

const project = createProject({ name: 'Threads', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const anna: Actor = { kind: 'operator', person: { id: 'anna', name: 'Anna', effects: ['read', 'write', 'destructive'], manage: true } };
const boris: Actor = { kind: 'operator', person: { id: 'boris', name: 'Boris', effects: ['read', 'write'], manage: false } };
['anna', 'boris', 'carol'].forEach((id, i) => peopleStore.savePerson({ id, name: id, role: 'owner', created: i, last_seen: 0, disabled: 0, pending: 0 }));
const made = (title: string, status: 'backlog' | 'running' | 'review' = 'backlog') => {
  const task = run(taskCreate, { project_id: project.id, title }, anna);
  setTask(task.id, { status }, false);
  return task.id;
};
const idle = async (id: string) => { while (chatBusy(id)) await new Promise((resolve) => setTimeout(resolve)); };
const spoken = (lines: { role: string; text: string }[]) => lines.filter((line) => line.role === 'user' || line.role === 'agent');
const said = (id: string) => spoken(listChat(id)).map((line) => [line.role, line.text]);

test('while a step agent runs, a message in the thread goes to that agent as a task message and no lead thread is opened', () => {
  const working = made('Rework the fee model', 'running');
  const answer = run(taskTalk, { id: working, text: 'Keep the old rounding for refunds', request_id: 'r1' }, anna);
  expect(answer).toEqual({ to: 'agent', conversation_id: null });
  expect(listEvents(working).findLast((e) => e.kind === 'user')?.text).toBe('Keep the old rounding for refunds');
  expect(getTask(working)?.pending_input).toContain('Keep the old rounding for refunds');
  expect(getTask(working)?.status).toBe('running');
  expect(run(taskThread, { id: working }, anna)).toEqual({ messages: [], busy: false, conversation: '' });
});

test('a message in the thread of a running task sent again with the same request id reaches its agent once, and a different one with that id is refused', () => {
  const working = made('Retry the payout export', 'running');
  const message = { id: working, text: 'Use the new bank format', request_id: 'r-once' };
  run(taskTalk, message, anna);
  run(taskTalk, message, anna);
  expect(listEvents(working).filter((e) => e.kind === 'user').map((e) => e.text)).toEqual(['Use the new bank format']);
  expect(getTask(working)?.pending_input.match(/Use the new bank format/g)).toHaveLength(1);
  expect(() => run(taskTalk, { ...message, text: 'Use the old bank format' }, anna)).toThrow(CommandError);
  run(taskTalk, { ...message, text: 'Use the old bank format', request_id: 'r-twice' }, anna);
  expect(listEvents(working).filter((e) => e.kind === 'user')).toHaveLength(2);
});

test('when nothing runs, the message goes to the lead in the writer\'s own thread about the task, with the task in context', async () => {
  const waiting = made('Pick the fee rounding', 'review');
  const answer = run(taskTalk, { id: waiting, text: 'What is it waiting for?', request_id: 'r2' }, anna);
  expect(answer.to).toBe('lead');
  const thread = getConversation(answer.conversation_id ?? '');
  expect(thread).toMatchObject({ project_id: project.id, person_id: 'anna', task_id: waiting, title: 'Pick the fee rounding' });
  await idle(thread?.id ?? '');
  expect(prompts.at(-1)).toContain('What is it waiting for?');
  expect(prompts.at(-1)).toContain(waiting);
  expect(prompts.at(-1)).toContain('Pick the fee rounding');
  expect(said(thread?.id ?? '')).toEqual([['user', 'What is it waiting for?'], ['agent', ANSWER]]);
  expect(getTask(waiting)?.status).toBe('review');
  expect(listEvents(waiting).some((e) => e.kind === 'user')).toBe(false);
  const shown = run(taskThread, { id: waiting }, anna);
  expect(shown.conversation).toBe(thread?.id ?? '');
  expect(spoken(shown.messages).map((line) => line.text)).toEqual(['What is it waiting for?', ANSWER]);
  expect(run(taskTalk, { id: waiting, text: 'And then?', request_id: 'r3' }, anna).conversation_id).toBe(thread?.id ?? null);
  await idle(thread?.id ?? '');
});

test('each person keeps their own thread of a task and does not see another\'s', async () => {
  const shared = made('Write the runbook');
  const annas = run(taskTalk, { id: shared, text: 'Anna asks', request_id: 'r4' }, anna).conversation_id ?? '';
  await idle(annas);
  const boriss = run(taskTalk, { id: shared, text: 'Boris asks', request_id: 'r5' }, boris).conversation_id ?? '';
  await idle(boriss);
  expect(boriss).not.toBe(annas);
  expect(getConversation(boriss)?.person_id).toBe('boris');
  expect(spoken(run(taskThread, { id: shared }, boris).messages).map((line) => line.text)).toEqual(['Boris asks', ANSWER]);
  expect(() => run(chatStop, { project_id: project.id, conversation_id: annas }, boris)).toThrow(CommandError);
});

test('a task thread never becomes the person\'s main conversation', async () => {
  const main = createConversation(project.id, 'carol');
  const carol: Actor = { kind: 'operator', person: { id: 'carol', name: 'Carol', effects: ['read', 'write'], manage: false } };
  const thread = run(taskTalk, { id: made('Cache token metadata'), text: 'Is this needed?', request_id: 'r6' }, carol).conversation_id ?? '';
  await idle(thread);
  expect(currentConversation(project.id, 'carol').id).toBe(main.id);
});

test('the lead reads the thread it keeps with the person it answers when it looks at the task, and only that person\'s', async () => {
  const task = made('Drop the old CSV export');
  const thread = run(taskTalk, { id: task, text: 'Who still uses the CSV?', request_id: 'r7' }, anna).conversation_id ?? '';
  await idle(thread);
  const found = getTask(task);
  if (!found) throw new Error('task missing');
  expect(taskDetails(found, 5, 'anna').thread).toEqual(['[person] Who still uses the CSV?', `[you] ${ANSWER}`]);
  expect(taskDetails(found, 5, 'boris').thread).toBeUndefined();
});

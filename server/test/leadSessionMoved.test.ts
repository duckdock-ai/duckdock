import { signedBy } from '../src/people/people.ee.js';
import { afterAll, expect, mock, test } from 'bun:test';
import * as sdk from '@anthropic-ai/claude-agent-sdk';
import type { Options, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { claudeCodeConnection } from './kit/connections.js';
import { untilIdle } from './kit/wait.js';

claudeCodeConnection();

const USAGE = { input_tokens: 1, output_tokens: 1 };
const DEAD_SESSION = 'session-of-another-account';
const SUMMARY = 'Summary: the person wants the login page fixed.';
const GONE = `No conversation found with session ID: ${DEAD_SESSION}`;
const BROKEN = 'Boom inside Claude Code';
interface Seen { prompt: string; resume: string | undefined; system: string }
const seen: Seen[] = [];
let nextSession = 0;

const textOf = async (prompt: string | AsyncIterable<SDKUserMessage>): Promise<string> => {
  if (typeof prompt === 'string') return prompt;
  const first = await prompt[Symbol.asyncIterator]().next();
  const content = first.done ? '' : first.value.message.content;
  if (!Array.isArray(content)) return typeof content === 'string' ? content : '';
  return content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
};
const systemOf = (options: Options | undefined): string => {
  const system = options?.systemPrompt;
  if (typeof system === 'string') return system;
  return system && !Array.isArray(system) && system.type === 'preset' ? system.append ?? '' : '';
};

function fakeQuery({ prompt, options }: { prompt: string | AsyncIterable<SDKUserMessage>; options?: Options }) {
  const turn = (async function* () {
    const text = await textOf(prompt);
    seen.push({ prompt: text, resume: options?.resume, system: systemOf(options) });
    if (options?.resume === DEAD_SESSION) {
      yield { type: 'result', subtype: 'error_during_execution', is_error: true, duration_ms: 1, num_turns: 0, usage: USAGE, errors: [GONE] };
      return;
    }
    nextSession += 1;
    yield { type: 'system', subtype: 'init', session_id: options?.resume ?? `fresh-${nextSession}`, model: 'claude-haiku-4-5' };
    if (text.endsWith('Break')) {
      yield { type: 'result', subtype: 'error_during_execution', is_error: true, duration_ms: 1, num_turns: 1, usage: USAGE, errors: [BROKEN] };
      return;
    }
    const said = options?.systemPrompt === SUMMARY_SYSTEM ? SUMMARY : 'Answered.';
    yield { type: 'assistant', parent_tool_use_id: null, message: { model: 'claude-haiku-4-5', content: [{ type: 'text', text: said }] } };
    yield { type: 'result', subtype: 'success', is_error: false, result: said, duration_ms: 1, num_turns: 1, usage: USAGE };
  })();
  return Object.assign(turn, { interrupt: async () => undefined, getContextUsage: async () => undefined });
}
mock.module('@anthropic-ai/claude-agent-sdk', () => ({ ...sdk, query: fakeQuery, getSessionMessages: async () => [] }));

const { SUMMARY_SYSTEM } = await import('../src/agents/adapters/duckdock/compaction.js');
const { addChat, createConnection, createProject, currentConversation, deleteConnection, deleteProject, getConversation, listChat, listConnections, updateConversation } = await import('../src/db.js');
const { claudeLeadReady } = await import('./kit/lead.js');
claudeLeadReady();
const { chatBusy, sendChat } = await import('../src/chat/chat.js');
const { m } = await import('../src/platform/i18n.js');
const { modelFailure } = await import('../src/agents/providers.shared.js');

const LONG_LINE_CHARS = 30_000;
const EARLY_TURNS = 4;
const idle = async (projectId: string) => { const id = currentConversation(projectId, signedBy()).id; await untilIdle(() => chatBusy(id), 'the chat to be idle'); };
const made: { projects: string[]; connections: string[] } = { projects: [], connections: [] };
afterAll(() => { made.projects.forEach(deleteProject); made.connections.forEach(deleteConnection); });
const newProject = (name: string) => { const project = createProject({ name, repo_path: '/nowhere', base_branch: 'main', slots: 1 }); made.projects.push(project.id); return project; };
const leadConnection = () => listConnections().find((c) => c.runtime === 'claude-code')?.id ?? '';

function earlierChat(name: string, turns: number, lineChars: number) {
  const project = newProject(name);
  const conversation = currentConversation(project.id, signedBy());
  addChat(project.id, 'user', 'Please fix the login page.', { conversationId: conversation.id });
  for (let i = 0; i < turns; i += 1) {
    addChat(project.id, 'agent', `Step ${i}: ${'a'.repeat(lineChars)}`, { conversationId: conversation.id });
    addChat(project.id, 'user', `Next ${i}`, { conversationId: conversation.id });
  }
  addChat(project.id, 'agent', 'Latest answer about the login page.', { conversationId: conversation.id });
  return { project, conversation };
}

test('a conversation whose session another connection made goes on in a fresh session with a summary and the recent turns', async () => {
  const other = createConnection({ name: 'Other account', runtime: 'claude-code', provider: 'claude' });
  made.connections.push(other.id);
  const { project, conversation } = earlierChat('Moved', EARLY_TURNS, LONG_LINE_CHARS);
  updateConversation(conversation.id, { session_id: DEAD_SESSION, session_runtime: 'claude-code', session_connection: other.id });
  seen.length = 0;
  sendChat(project.id, 'Go on');
  await idle(project.id);
  expect(seen.some((one) => one.resume === DEAD_SESSION)).toBe(false);
  const lead = seen.find((one) => one.prompt.endsWith('Go on'));
  expect(lead?.resume).toBeUndefined();
  expect(lead?.prompt).toContain(SUMMARY);
  expect(lead?.prompt).toContain('Latest answer about the login page.');
  expect(seen.some((one) => one.system === SUMMARY_SYSTEM && one.prompt.includes('Please fix the login page.'))).toBe(true);
  const lines = listChat(currentConversation(project.id, signedBy()).id);
  expect(lines.filter((line) => line.role === 'system').map((line) => line.text)).toContain(m().leadSessionMoved);
  expect(lines.some((line) => line.role === 'failure')).toBe(false);
  expect(lines.at(-2)?.text).toBe('Answered.');
  const after = getConversation(conversation.id);
  expect({ session: after?.session_id?.startsWith('fresh-'), connection: after?.session_connection }).toEqual({ session: true, connection: leadConnection() });
});

test('a session Claude Code no longer finds is not resumed again: the turn goes on in a fresh session with the chat so far', async () => {
  const { project, conversation } = earlierChat('Gone', 1, 10);
  updateConversation(conversation.id, { session_id: DEAD_SESSION, session_runtime: 'claude-code', session_connection: '' });
  seen.length = 0;
  sendChat(project.id, 'Still there?');
  await idle(project.id);
  expect(seen.filter((one) => one.resume === DEAD_SESSION)).toHaveLength(1);
  const fresh = seen.find((one) => one.prompt.endsWith('Still there?') && one.resume === undefined);
  expect(fresh?.prompt).toContain('Please fix the login page.');
  expect(fresh?.prompt).toContain('Latest answer about the login page.');
  expect(seen.some((one) => one.system === SUMMARY_SYSTEM)).toBe(false);
  const lines = listChat(currentConversation(project.id, signedBy()).id);
  expect(lines.some((line) => line.role === 'failure')).toBe(false);
  expect(lines.filter((line) => line.role === 'system').map((line) => line.text)).toContain(m().leadSessionMoved);
  const kept = getConversation(conversation.id)?.session_id;
  expect(kept?.startsWith('fresh-')).toBe(true);
  sendChat(project.id, 'And now?');
  await idle(project.id);
  expect(seen.at(-1)?.resume).toBe(kept ?? 'none');
});

test('a failed chat turn says in plain words what Claude Code reported, with its own detail under it', async () => {
  const project = newProject('Broken');
  sendChat(project.id, 'Break');
  await idle(project.id);
  const failure = listChat(currentConversation(project.id, signedBy()).id).find((line) => line.role === 'failure');
  const said = failure ? modelFailure(failure.text) : undefined;
  expect(said?.reason).toBe('unknown');
  expect(said?.detail).toBe(`${m().claudeStoppedWith('error_during_execution')}\n${BROKEN}`);
  expect(said?.detail).not.toContain('error_during_execution');
});

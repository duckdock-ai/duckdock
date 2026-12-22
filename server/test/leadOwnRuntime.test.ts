import { signedBy } from '../src/people/people.ee.js';
import { afterAll, expect, test } from 'bun:test';
import { z } from 'zod';
import '../src/flows/dispatcher.js';
import { createConnection, createProject, currentConversation, deleteConnection, forgetSettingsStartingWith, listChat, setConnection, setSetting } from '../src/db.js';
import { seal } from '../src/agents/connections.js';
import { chatBusy, sendChat } from '../src/chat/chat.js';
import { liveTurnOf } from '../src/chat/liveTurn.js';
import { onAnnounced } from '../src/platform/bus.js';
import { untilIdle } from './kit/wait.js';
import { fakeServer } from './kit/server.js';

const PIECES = ['Hello ', 'from ', 'the own ', 'runtime.'];
const completion = z.object({ messages: z.array(z.object({ role: z.string() })), tools: z.array(z.object({ function: z.object({ name: z.string() }) })).optional() });
const asked: { tools: string[]; last: string }[] = [];
const sse = (chunks: unknown[]) => new Response(chunks.map((one) => `data: ${JSON.stringify(one)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
const chunk = (delta: unknown, finish: string | null = null) => ({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'own-model', choices: [{ index: 0, delta, finish_reason: finish }] });
const USAGE = { id: 'c', object: 'chat.completion.chunk', created: 1, model: 'own-model', choices: [], usage: { prompt_tokens: 100, completion_tokens: 7, total_tokens: 107 } };
const server = fakeServer(async (request) => {
    const path = new URL(request.url).pathname;
    if (path.endsWith('/models')) return Response.json({ data: [{ id: 'own-model', object: 'model' }] });
    if (!path.endsWith('/chat/completions')) return new Response('not here', { status: 404 });
    const body = completion.parse(await request.json());
    const last = body.messages.at(-1);
    asked.push({ tools: (body.tools ?? []).map((one) => one.function.name), last: last?.role ?? '' });
    if (last?.role === 'tool') return sse([...PIECES.map((text) => chunk({ content: text })), chunk({}, 'stop'), USAGE]);
    return sse([chunk({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'list_tasks', arguments: '{}' } }] }), chunk({}, 'tool_calls'), USAGE]);
});

const own = createConnection({ name: 'Own server', runtime: 'duckdock', provider: 'openai-compatible', auth: 'endpoint', base_url: `http://127.0.0.1:${server.port}/v1`, models: 'own-model', secret: seal('key') });
setConnection(own.id, { ok: 1, checked: Date.now() });
setSetting('chat_runtime', 'claude-code');
setSetting('chat_connection', own.id);
afterAll(() => { server.stop(); deleteConnection(own.id); forgetSettingsStartingWith('chat_connection'); forgetSettingsStartingWith('chat_runtime'); });
const project = createProject({ name: 'Own runtime', repo_path: '/nowhere', base_branch: 'main', slots: 1 });

test('with only an OpenAI-compatible server, the lead answers on DuckDock\'s own runtime with its tools, streaming as it writes', async () => {
  const streamed: string[] = [];
  const stop = onAnnounced({ chat_draft: (event) => { for (const part of event.parts) streamed.push(part.delta); } });
  sendChat(project.id, 'What is on the board?');
  await untilIdle(() => chatBusy(currentConversation(project.id, signedBy()).id), 'the chat to be idle');
  stop();
  const said = listChat(currentConversation(project.id, signedBy()).id).map((line) => [line.role, line.role === 'tool' ? line.text.split(' ')[0] : line.text]);
  expect(said).toEqual([['user', 'What is on the board?'], ['tool', 'list_tasks'], ['agent', PIECES.join('')], ['summary', expect.any(String)]]);
  expect(asked[0]?.tools).toContain('list_tasks');
  expect(asked[0]?.tools).toContain('ask_person');
  expect(asked[0]?.tools).not.toContain('Bash');
  expect(streamed.join('')).toContain('from the own');
  expect(liveTurnOf(currentConversation(project.id, signedBy()).id).parts).toEqual([]);
  expect(currentConversation(project.id, signedBy()).session_runtime).toBe('duckdock');
});

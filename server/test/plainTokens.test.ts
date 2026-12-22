import { currentConversation } from '../src/db.js';
import { signedBy } from '../src/people/people.ee.js';
import { afterAll, expect, test } from 'bun:test';
import { z } from 'zod';
import '../src/flows/dispatcher.js';
import { createConnection, createProject, deleteConnection, forgetSettingsStartingWith, listChat, setConnection, setSetting } from '../src/db.js';
import { seal } from '../src/agents/connections.js';
import { chatBusy, sendChat } from '../src/chat/chat.js';
import { plainOf } from '../src/shapes/tokens.shared.js';
import { untilIdle } from './kit/wait.js';
import { fakeServer } from './kit/server.js';

const FRESH = 1200;
const CACHED = 3000;
const OUT = 80;
const chunk = (delta: unknown, finish: string | null = null) => ({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'own-model', choices: [{ index: 0, delta, finish_reason: finish }] });
const usage = { id: 'c', object: 'chat.completion.chunk', created: 1, model: 'own-model', choices: [], usage: { prompt_tokens: FRESH + CACHED, completion_tokens: OUT, total_tokens: FRESH + CACHED + OUT, prompt_tokens_details: { cached_tokens: CACHED } } };
const server = fakeServer((request) => {
    if (!new URL(request.url).pathname.endsWith('/chat/completions')) return new Response('not here', { status: 404 });
    const frames = [chunk({ content: 'Nothing waits.' }), chunk({}, 'stop'), usage];
    return new Response(frames.map((one) => `data: ${JSON.stringify(one)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
});
const own = createConnection({ name: 'Counted server', runtime: 'duckdock', provider: 'openai-compatible', auth: 'endpoint', base_url: `http://127.0.0.1:${server.port}/v1`, models: 'own-model', secret: seal('key') });
setConnection(own.id, { ok: 1, checked: Date.now() });
setSetting('chat_runtime', 'duckdock');
setSetting('chat_connection', own.id);
afterAll(() => { void server.stop(); deleteConnection(own.id); forgetSettingsStartingWith('chat_connection'); forgetSettingsStartingWith('chat_runtime'); });
const project = createProject({ name: 'Counted', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const worked = z.object({ tokens: z.number() });

test('the plain token count is new input and output, without what was read from the cache', () => {
  expect(plainOf({ tokens_in: FRESH + CACHED, cache_read: CACHED, tokens_out: OUT })).toBe(FRESH + OUT);
});

test('the summary of a lead agent turn counts the same plain tokens as the spend shows', async () => {
  sendChat(project.id, 'What waits?');
  await untilIdle(() => chatBusy(currentConversation(project.id, signedBy()).id), 'the chat to be idle');
  const summary = listChat(currentConversation(project.id, signedBy()).id).find((line) => line.role === 'summary');
  expect(worked.parse(JSON.parse(summary?.text ?? '{}')).tokens).toBe(FRESH + OUT);
});

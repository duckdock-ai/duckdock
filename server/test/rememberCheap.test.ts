import { signedBy } from '../src/people/people.ee.js';
import { afterAll, expect, test } from 'bun:test';
import { z } from 'zod';
import { addChat, createConnection, createProject, currentConversation, deleteConnection, forgetSettingsStartingWith, getConversation, getSetting, listChat, listMemory, listMemoryVersions, personNotes, setConnection, setSetting } from '../src/db.js';
import { savedOf } from '../src/chat/saved.shared.js';
import { run } from '../src/platform/command.js';
import { conversationRemember } from '../src/chat/remember.js';

const SMALL = 'small-model';
const asked = z.object({ model: z.string(), system: z.string(), messages: z.array(z.object({ content: z.string() })) });
const reviews: z.infer<typeof asked>[] = [];
const answer = JSON.stringify({ person_add: ['Prefers answers in one line.'], person_remove: [], project: [{ kind: 'decision', title: 'Releases go out on Fridays', text: 'Chosen so the week is free for fixes.' }] });
const model = Bun.serve({
  hostname: '127.0.0.1', port: 0,
  fetch: async (req) => {
    const path = new URL(req.url).pathname;
    if (path === '/v1/models') return Response.json({ data: [{ type: 'model', id: SMALL, display_name: 'Small', created_at: '2026-01-01T00:00:00Z' }], has_more: false, first_id: SMALL, last_id: SMALL });
    const body = asked.parse(await req.json());
    const review = body.system.startsWith('You keep what DuckDock remembers');
    if (review) reviews.push(body);
    return Response.json({ id: 'm', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', content: [{ type: 'text', text: review ? answer : 'ru: x\nen: x' }], usage: { input_tokens: 900, output_tokens: 60 } });
  },
});
const TERMS_KEYS = ['knowledge_terms_model', 'knowledge_terms_connection'];
const termsBefore = TERMS_KEYS.map((key) => [key, getSetting(key)] as const);
const endpoint = createConnection({ name: 'Local', runtime: 'claude-code', auth: 'endpoint', base_url: `http://127.0.0.1:${model.port}` });
setConnection(endpoint.id, { ok: 1, checked: Date.now() });
setSetting('knowledge_terms_model', SMALL);
setSetting('knowledge_terms_connection', endpoint.id);
const project = createProject({ name: 'Remember', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
afterAll(() => {
  model.stop(true);
  deleteConnection(endpoint.id);
  for (const [key, value] of termsBefore) {
    if (value === undefined) forgetSettingsStartingWith(key);
    else setSetting(key, value);
  }
});
const operator = { kind: 'operator' } as const;

test('a memory review sends only the new messages to one small call and keeps what it found', async () => {
  const conversation = currentConversation(project.id, signedBy());
  addChat(project.id, 'user', 'We release on Fridays, keep the week for fixes.', { conversationId: currentConversation(project.id, signedBy()).id });
  addChat(project.id, 'agent', 'Noted.', { conversationId: currentConversation(project.id, signedBy()).id });
  const kept = await run(conversationRemember, { id: conversation.id }, operator);
  expect(reviews).toHaveLength(1);
  expect(reviews[0]?.model).toBe(SMALL);
  expect(reviews[0]?.messages[0]?.content).toContain('Person: We release on Fridays');
  expect(kept.saved).toEqual(['Prefers answers in one line.', 'Releases go out on Fridays']);
  expect(kept.tokens).toBe(960);
  expect(personNotes.of('operator').map((n) => n.note)).toContain('Prefers answers in one line.');
  const page = listMemory(project.id).find((one) => one.title === 'Releases go out on Fridays');
  expect(page?.confirmed).toBe(0);
  expect(listMemoryVersions(page?.id ?? '')[0]).toMatchObject({ origin: 'review', conversation_id: conversation.id });
  const line = listChat(currentConversation(project.id, signedBy()).id).findLast((one) => one.role === 'knowledge');
  expect(line && savedOf(line.text)).toEqual({ by: 'review', pages: [{ id: page?.id ?? '', title: 'Releases go out on Fridays' }], notes: ['Prefers answers in one line.'], tokens: 960 });

  addChat(project.id, 'user', 'Answer me in one line from now on.', { conversationId: currentConversation(project.id, signedBy()).id });
  await run(conversationRemember, { id: getConversation(conversation.id)?.id ?? '' }, operator);
  const second = reviews[1]?.messages[0]?.content ?? '';
  expect(second).toContain('Person: Answer me in one line');
  expect(second).not.toContain('We release on Fridays, keep');
});

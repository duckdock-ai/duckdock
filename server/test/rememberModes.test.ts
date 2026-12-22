import { afterAll, expect, test } from 'bun:test';
import { z } from 'zod';
import '../src/chat/remember.js';
import { addChat, createConnection, createProject, currentConversation, deleteConnection, forgetSetting, getConversation, getSetting, listMemory, peopleStore, personNotes, setConnection, setSetting, updateConversation, type Conversation } from '../src/db.js';
import { announce } from '../src/platform/lifecycle.js';
import { run, type PersonRef } from '../src/platform/command.js';
import { personNotesList } from '../src/chat/personNotes.js';
import { signedBy } from '../src/people/people.ee.js';
import { untilIdle } from './kit/wait.js';
import { fakeServer } from './kit/server.js';

const SMALL = 'small-model';
const REVIEW_WAIT_STEPS = 200;
const REVIEW_WAIT_MS = 10;
const asked = z.object({ model: z.string(), system: z.string() });
let reviews = 0;
const answer = JSON.stringify({ person_add: ['Wants the plan before the code.'], person_remove: [], project: [{ kind: 'decision', title: 'Plans are agreed before code', text: 'Said in the conversation.' }] });
const model = fakeServer(async (req) => {
    if (new URL(req.url).pathname === '/v1/models') return Response.json({ data: [{ type: 'model', id: SMALL, display_name: 'Small', created_at: '2026-01-01T00:00:00Z' }], has_more: false, first_id: SMALL, last_id: SMALL });
    const body = asked.parse(await req.json());
    const review = body.system.startsWith('You keep what DuckDock remembers');
    if (review) reviews += 1;
    return Response.json({ id: 'm', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', content: [{ type: 'text', text: review ? answer : 'ru: x\nen: x' }], usage: { input_tokens: 10, output_tokens: 5 } });
  }
);
const KEYS = ['service_memory_model', 'service_memory_connection', 'chat_memory_interval', 'roles', 'access'];
const before = KEYS.map((key) => [key, getSetting(key)] as const);
const endpoint = createConnection({ name: 'Local', runtime: 'claude-code', auth: 'endpoint', base_url: `http://127.0.0.1:${model.port}` });
setConnection(endpoint.id, { ok: 1, checked: Date.now() });
setSetting('service_memory_model', SMALL);
setSetting('service_memory_connection', endpoint.id);
setSetting('chat_memory_interval', '1');
setSetting('roles', JSON.stringify([
  { id: 'owner', name: 'Owner', effects: ['read', 'write', 'destructive'], manage: true },
  { id: 'member', name: 'Member', effects: ['read', 'write'], manage: false },
  { id: 'reader', name: 'Reader', effects: ['read'], manage: false },
]));
setSetting('access', 'shared');
afterAll(() => {
  model.stop();
  deleteConnection(endpoint.id);
  for (const [key, value] of before) { if (value === undefined) forgetSetting(key); else setSetting(key, value); }
});

const mia: PersonRef = { id: 'person-mia', name: 'Mia', effects: ['read', 'write'], manage: false };
const rex: PersonRef = { id: 'person-rex', name: 'Rex', effects: ['read'], manage: false };
peopleStore.savePerson({ id: mia.id, name: mia.name, role: 'member', created: 1, last_seen: 0, disabled: 0, pending: 0 });
peopleStore.savePerson({ id: rex.id, name: rex.name, role: 'reader', created: 2, last_seen: 0, disabled: 0, pending: 0 });

async function answered(conversation: Conversation, sender: PersonRef | undefined): Promise<Conversation | undefined> {
  addChat(conversation.project_id, 'user', 'Show me the plan before you write any code.', { conversationId: conversation.id });
  addChat(conversation.project_id, 'agent', 'Understood.', { conversationId: conversation.id });
  announce('leadAnswered', { conversationId: conversation.id, sender });
  await untilIdle(() => !getConversation(conversation.id)?.remembered, 'the review to remember the conversation', REVIEW_WAIT_STEPS * REVIEW_WAIT_MS).catch(() => true);
  return getConversation(conversation.id);
}

test.each(['read', 'ask', 'auto'] as const)('the background review of a conversation runs in the %s mode too', async (mode) => {
  const project = createProject({ name: `Review in ${mode}`, repo_path: '/nowhere', base_branch: 'main', slots: 1 });
  const conversation = currentConversation(project.id, mia.id);
  updateConversation(conversation.id, { mode });
  const seen = reviews;
  const after = await answered(conversation, mia);
  expect(reviews).toBe(seen + 1);
  expect(after?.remembered).toBeGreaterThan(0);
  expect(listMemory(project.id).map((page) => page.title)).toContain('Plans are agreed before code');
  expect(personNotes.of(mia.id).map((note) => note.note)).toContain('Wants the plan before the code.');
});

test('the review keeps within the rights of the person whose conversation it is, whoever spoke last', async () => {
  const project = createProject({ name: 'Review rights', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
  const conversation = currentConversation(project.id, rex.id);
  updateConversation(conversation.id, { shared: 1, mode: 'auto' });
  const after = await answered(conversation, mia);
  expect(after?.remembered).toBeGreaterThan(0);
  expect(listMemory(project.id).map((page) => page.title)).not.toContain('Plans are agreed before code');
  expect(personNotes.of(rex.id)).toEqual([]);
});

test('on a DuckDock without people the review keeps the notes where the person reads them', async () => {
  setSetting('access', 'local');
  const project = createProject({ name: 'Review alone', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
  const conversation = currentConversation(project.id, signedBy());
  const after = await answered(conversation, undefined);
  setSetting('access', 'shared');
  expect(after?.remembered).toBeGreaterThan(0);
  expect(run(personNotesList, {}, { kind: 'operator' }).notes).toContain('Wants the plan before the code.');
});

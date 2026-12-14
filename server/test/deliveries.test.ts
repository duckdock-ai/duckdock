import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { createServiceConnection, getDelivery, notifyStore, setDelivery, deliveriesOf, type Delivery } from '../src/db.js';
import { seal } from '../src/agents/connections.js';
import { slack } from '../src/services/catalog/chats.js';
import { addService } from '../src/services/serviceRegistry.js';
import { raise, settle } from '../src/people/attention.js';
import { MACHINE_PERSON } from '../src/people/notifySettings.js';
import { DELIVERY_BACKOFF_MS, DELIVERY_STALE_MS, attemptDelivery, deliveryRetry, recoverDeliveries, watchChatDelivery } from '../src/notify/deliveries.js';
import { deliverDigest } from '../src/notify/digest.js';
import { run, type PersonRef } from '../src/platform/command.js';
import { getLanguage, m, setLanguage } from '../src/platform/i18n.js';
import { until } from './instance.js';

const SETTLE_MS = 10_000;
const SERVICE = 'test-chat';
const CHANNEL = 'C1';
const SENT_TS = '1700000000.000100';
const before = getLanguage();
const said: string[] = [];
let answer: () => Response = () => Response.json({ ok: true, ts: SENT_TS, channel: CHANNEL });
const chat = Bun.serve({
  port: 0, hostname: '127.0.0.1',
  fetch: async (request) => {
    const url = new URL(request.url);
    if (url.pathname === '/api/auth.test') return Response.json({ ok: true, user: 'bot' });
    said.push(String((await request.json() as { text?: unknown }).text ?? ''));
    return answer();
  },
});
const address = `http://127.0.0.1:${chat.port}`;
const removeService = addService({ ...slack, id: SERVICE, base: address, test: { ...slack.test, url: `${address}/api/auth.test` } });
const connection = createServiceConnection({ service: SERVICE, name: 'Team chat', fields: seal(JSON.stringify({ bot_token: 'xoxb-made-up-token' })), person_id: '' });
let subjects = 0;

beforeAll(() => {
  setLanguage('en');
  watchChatDelivery();
  notifyStore.save(MACHINE_PERSON, { chat: JSON.stringify({ connection, channel: CHANNEL }), kinds: JSON.stringify({ problem: { chat: true }, digest: { chat: true } }), quiet: JSON.stringify({ on: false, from: '22:00', to: '08:00' }) });
});
afterAll(() => {
  for (let at = 1; at <= subjects; at += 1) settle(`deliveries:${at}`);
  setLanguage(before);
  removeService();
  void chat.stop(true);
});
beforeEach(() => { said.length = 0; answer = () => Response.json({ ok: true, ts: SENT_TS, channel: CHANNEL }); });

function notice(title: string) {
  subjects += 1;
  const subject = `deliveries:${subjects}`;
  const raised = raise({ project_id: '', subject, kind: 'problem', title, text: 'A key does not work.', people: [] });
  const row = deliveriesOf(MACHINE_PERSON, 100).find((one) => one.notice_id === raised.id);
  return { raised, subject, row };
}
const settled = (id: number) => until(async () => { const row = getDelivery(id); return row && row.status !== 'pending' && row.status !== 'sending' ? row : undefined; }, SETTLE_MS, 'the delivery to settle');
const present = (row: Delivery | undefined): Delivery => { if (!row) throw new Error('no delivery'); return row; };

test('a notice for a person with chat on becomes a pending delivery, and the reply ids are kept', async () => {
  const { row } = notice('Pending first');
  expect(present(row).status).toBe('pending');
  const sent = await settled(present(row).id);
  expect(sent.status).toBe('sent');
  expect(sent.external_id).toBe(SENT_TS);
  expect(sent.thread_id).toBe(SENT_TS);
  expect(said.some((text) => text.includes('Pending first'))).toBe(true);
});

test('a 503 is retried on the ladder and then sent', async () => {
  answer = () => new Response('{"ok":false,"error":"service_unavailable"}', { status: 503 });
  const { row } = notice('Down for a while');
  const id = present(row).id;
  await until(async () => (getDelivery(id)?.attempts === 1 && getDelivery(id)?.status === 'pending' ? true : undefined), SETTLE_MS, 'the first try');
  expect(present(getDelivery(id)).next_at).toBeGreaterThan(Date.now());
  answer = () => Response.json({ ok: true, ts: SENT_TS, channel: CHANNEL });
  const done = await attemptDelivery(id, Date.now() + DELIVERY_BACKOFF_MS[0] + 1);
  expect(done?.status).toBe('sent');
  expect(done?.attempts).toBe(2);
});

test('a 401 fails at once without retry', async () => {
  answer = () => new Response('{"ok":false,"error":"invalid_auth"}', { status: 401 });
  const { row } = notice('Bad token');
  const failed = await settled(present(row).id);
  expect(failed.status).toBe('failed');
  expect(failed.attempts).toBe(1);
  expect(failed.last_error).toContain('401');
});

test('a sending row found at start is sent again with the may-be-a-repeat line', async () => {
  answer = () => new Response('{"ok":false,"error":"service_unavailable"}', { status: 503 });
  const { row } = notice('Cut by a restart');
  const id = present(row).id;
  await until(async () => (getDelivery(id)?.attempts === 1 ? true : undefined), SETTLE_MS, 'the first try');
  setDelivery(id, { status: 'sending' });
  answer = () => Response.json({ ok: true, ts: SENT_TS, channel: CHANNEL });
  said.length = 0;
  recoverDeliveries();
  const sent = await settled(id);
  expect(sent.status).toBe('sent');
  expect(said.some((text) => text.includes('Cut by a restart') && text.includes(m().maybeRepeat))).toBe(true);
});

test('a closed notice is not sent', async () => {
  answer = () => new Response('{"ok":false,"error":"service_unavailable"}', { status: 503 });
  const { row, subject } = notice('Already answered');
  const id = present(row).id;
  await until(async () => (getDelivery(id)?.attempts === 1 ? true : undefined), SETTLE_MS, 'the first try');
  settle(subject);
  said.length = 0;
  const done = await attemptDelivery(id, Date.now() + DELIVERY_BACKOFF_MS[0] + 1);
  expect(done?.status).toBe('failed');
  expect(done?.last_error).toBe(m().deliveryNotCurrent);
  expect(said).toEqual([]);
});

test('a delivery older than a day fails as too old', async () => {
  answer = () => new Response('{"ok":false,"error":"service_unavailable"}', { status: 503 });
  const { row } = notice('Very late');
  const id = present(row).id;
  await until(async () => (getDelivery(id)?.attempts === 1 ? true : undefined), SETTLE_MS, 'the first try');
  const done = await attemptDelivery(id, present(row).created + DELIVERY_STALE_MS + 1);
  expect(done?.status).toBe('failed');
  expect(done?.last_error).toBe(m().deliveryTooOld);
});

test('two wakers do not send one row twice', async () => {
  answer = () => new Response('{"ok":false,"error":"service_unavailable"}', { status: 503 });
  const { row } = notice('Only once');
  const id = present(row).id;
  await until(async () => (getDelivery(id)?.attempts === 1 ? true : undefined), SETTLE_MS, 'the first try');
  answer = () => Response.json({ ok: true, ts: SENT_TS, channel: CHANNEL });
  said.length = 0;
  const later = Date.now() + DELIVERY_BACKOFF_MS[0] + 1;
  await Promise.all([attemptDelivery(id, later), attemptDelivery(id, later)]);
  expect(said.filter((text) => text.includes('Only once')).length).toBe(1);
});

test('delivery.retry of someone else\'s row needs manage', async () => {
  answer = () => new Response('{"ok":false,"error":"invalid_auth"}', { status: 401 });
  const { row } = notice('Not yours');
  const failed = await settled(present(row).id);
  const someone: PersonRef = { id: 'someone', name: 'Someone', manage: false, effects: ['read', 'write'] } as PersonRef;
  expect(() => run(deliveryRetry, { id: failed.id }, { kind: 'operator', person: someone })).toThrow(m().needManage);
  expect(run(deliveryRetry, { id: failed.id }, { kind: 'operator' })?.status).toBe('pending');
});

test('the digest goes through the delivery log', async () => {
  await deliverDigest(MACHINE_PERSON);
  const row = deliveriesOf(MACHINE_PERSON, 100).find((one) => one.kind === 'digest');
  expect(row).toBeDefined();
});

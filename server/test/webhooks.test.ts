import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { DELIVERY_HEADER, GITHUB_DELIVERY_HEADER, GITHUB_EVENT_HEADER, GITHUB_SIGNATURE_HEADER, SIGNATURE_HEADER, TIMESTAMP_HEADER, signatureOf } from '../src/tasks/webhookSignature.js';
import { MAX_WEBHOOK_BODY_BYTES } from '../src/tasks/webhooks.js';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const TEST_WITHIN_MS = 120_000;
const WAIT_MS = 60_000;
const HOUR_S = 3600;
const idShape = z.object({ id: z.string() });
const eventShape = z.object({ kind: z.string(), actor: z.string(), text: z.string() });
const deliveryShape = z.object({ delivery: z.string(), outcome: z.string(), kind: z.string(), task_id: z.string().nullable() });
const hookShape = z.object({ id: z.string(), path: z.string(), deliveries: z.array(deliveryShape) });
const taskShape = z.object({ id: z.string(), title: z.string(), description: z.string() });

let dock: Instance;
let repo = '';
let projectId = '';
let hook: z.infer<typeof hookShape>;
let secret = '';

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'hooks\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Hooks' }, idShape)).id;
  await dock.call('project.update', { id: projectId, isolation: 'off' }, z.unknown());
  const pipeline = await dock.call('pipeline.save', { project_id: projectId, name: 'Person only', purpose: 'Waits for a person.', steps: [{ name: 'Look', type: 'human' }] }, idShape);
  hook = await dock.call('webhook.save', { project_id: projectId, name: 'Issues', title: 'Issue {{event.issue.title}}', description: 'Opened by {{event.sender}}', pipeline_id: pipeline.id }, hookShape);
  secret = (await dock.call('webhook.secret', { id: hook.id }, z.object({ secret: z.string() }))).secret;
  await dock.call('rule.save', { project_id: projectId, name: 'Note the delivery', event: 'service.event', command: 'task.comment', input: { id: '{{task.id}}', text: 'Delivered by {{event.trigger}} as {{event.key}}' } }, idShape);
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); rmSync(repo, { recursive: true, force: true }); });

const post = (path: string, body: string, headers: Record<string, string>) => fetch(`${dock.url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
const nowSeconds = () => String(Math.floor(Date.now() / 1000));
const signed = (body: string, delivery: string, at = nowSeconds(), key = secret) => ({ [SIGNATURE_HEADER]: signatureOf(key, `${at}.${body}`), [TIMESTAMP_HEADER]: at, [DELIVERY_HEADER]: delivery });
const deliveries = async () => (await dock.call('webhook.list', { project_id: projectId }, z.array(hookShape)))[0]?.deliveries ?? [];

describe('signed inbound webhooks', () => {
  test('a signed delivery makes a task from its JSON and a rule on service.event runs on it', async () => {
    const body = JSON.stringify({ issue: { title: 'Broken login' }, sender: 'ana' });
    expect((await post(hook.path, body, signed(body, 'd-1'))).status).toBe(202);
    const taskId = await until(async () => (await deliveries()).find((one) => one.delivery === 'd-1')?.task_id ?? undefined, WAIT_MS, 'the task of the delivery');
    await until(async () => { const events = await dock.get(`/api/tasks/${taskId}/events`, z.array(eventShape)); return events.some((one) => one.text === 'Delivered by Issues as d-1') ? events : undefined; }, WAIT_MS, 'the rule comment');
    const tasks = await dock.get('/api/state', z.object({ tasks: z.array(taskShape) }));
    expect(tasks.tasks.find((one) => one.id === taskId)).toMatchObject({ title: 'Issue Broken login', description: 'Opened by ana' });
  }, TEST_WITHIN_MS);

  test('a wrong secret, an old signature, no signature, a seen delivery, a body over the limit and an unknown address are refused and make nothing', async () => {
    const body = JSON.stringify({ issue: { title: 'x' } });
    expect((await post(hook.path, body, signed(body, 'd-2', nowSeconds(), 'whsec_other'))).status).toBe(401);
    expect((await post(hook.path, body, signed(body, 'd-3', String(Number(nowSeconds()) - HOUR_S)))).status).toBe(401);
    expect((await post(hook.path, body, {})).status).toBe(401);
    expect((await post(hook.path, body, signed(body, 'd-4'))).status).toBe(202);
    expect((await post(hook.path, body, signed(body, 'd-4'))).status).toBe(409);
    const big = JSON.stringify({ pad: 'x'.repeat(MAX_WEBHOOK_BODY_BYTES) });
    expect((await post(hook.path, big, signed(big, 'd-5'))).status).toBe(413);
    expect((await post('/hooks/nothing-here', body, signed(body, 'd-6'))).status).toBe(404);
    const listed = await deliveries();
    expect(listed.filter((one) => one.outcome === 'accepted').map((one) => one.delivery).sort()).toEqual(['d-1', 'd-4']);
    expect(listed.map((one) => one.outcome)).toEqual(expect.arrayContaining(['bad_signature', 'stale', 'unsigned', 'replayed', 'too_large']));
  }, TEST_WITHIN_MS);

  test('a page of another site cannot post to a webhook', async () => {
    const body = JSON.stringify({ issue: { title: 'x' } });
    expect((await post(hook.path, body, { ...signed(body, 'd-7'), origin: 'https://evil.example' })).status).toBe(403);
  }, TEST_WITHIN_MS);

  test('the GitHub format is checked over the body, keeps the event name, and a rotated secret stops the old one', async () => {
    const body = JSON.stringify({ action: 'opened', issue: { title: 'From GitHub' } });
    const github = (key: string, delivery: string) => ({ [GITHUB_SIGNATURE_HEADER]: signatureOf(key, body), [GITHUB_DELIVERY_HEADER]: delivery, [GITHUB_EVENT_HEADER]: 'issues' });
    expect((await post(hook.path, body, github(secret, 'g-1'))).status).toBe(202);
    expect((await deliveries()).find((one) => one.delivery === 'g-1')?.kind).toBe('issues');
    const fresh = (await dock.call('webhook.rotate', { id: hook.id }, z.object({ secret: z.string() }))).secret;
    expect((await post(hook.path, body, github(secret, 'g-2'))).status).toBe(401);
    expect((await post(hook.path, body, github(fresh, 'g-3'))).status).toBe(202);
    await dock.call('webhook.remove', { id: hook.id }, z.unknown());
    expect((await post(hook.path, body, github(fresh, 'g-4'))).status).toBe(404);
  }, TEST_WITHIN_MS);

  test('the list never shows a secret', async () => {
    const made = await dock.call('webhook.save', { project_id: projectId, name: 'Quiet', title: 'Quiet' }, z.record(z.string(), z.unknown()));
    expect(made).not.toHaveProperty('secret');
    expect(JSON.stringify(await dock.call('webhook.list', { project_id: projectId }, z.unknown()))).not.toContain('whsec_');
  }, TEST_WITHIN_MS);
});

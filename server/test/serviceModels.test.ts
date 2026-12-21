import { afterAll, expect, test } from 'bun:test';
import { z } from 'zod';
import { createConnection, createProject, deleteConnection, forgetSettingsStartingWith, getSetting, setConnection, setSetting } from '../src/db.js';
import { CommandError, consentedTo, run, type Actor } from '../src/platform/command.js';
import { assistRewrite } from '../src/knowledge/memoryCommands.js';
import { configGet, configSet, roleRun, serviceModelList, serviceModelSet, serviceRun } from '../src/settings/config.js';
import { SERVICE_ROLES } from '../src/settings/serviceRoles.shared.js';

const MAIN = 'main-model';
const SMALL = 'small-model';
const asked = z.object({ model: z.string() });
const models: string[] = [];
const server = Bun.serve({
  hostname: '127.0.0.1', port: 0,
  fetch: async (req) => {
    if (new URL(req.url).pathname === '/v1/models') return Response.json({ data: [MAIN, SMALL].map((id) => ({ type: 'model', id, display_name: id, created_at: '2026-01-01T00:00:00Z' })), has_more: false, first_id: MAIN, last_id: SMALL });
    const body = asked.parse(await req.json());
    models.push(body.model);
    return Response.json({ id: 'm', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', content: [{ type: 'text', text: 'rewritten' }], usage: { input_tokens: 10, output_tokens: 2 } });
  },
});
const LEAD_KEYS = ['chat_model', 'chat_connection'];
const before = LEAD_KEYS.map((key) => [key, getSetting(key)] as const);
const endpoint = createConnection({ name: 'Local', runtime: 'claude-code', auth: 'endpoint', base_url: `http://127.0.0.1:${server.port}` });
setConnection(endpoint.id, { ok: 1, checked: Date.now() });
setSetting('chat_model', MAIN);
setSetting('chat_connection', endpoint.id);
const project = createProject({ name: 'Service models', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const operator: Actor = { kind: 'operator' };
const lead: Actor = { kind: 'lead', projectId: project.id, mode: 'auto' };
afterAll(() => {
  server.stop(true);
  deleteConnection(endpoint.id);
  forgetSettingsStartingWith('service_');
  for (const [key, value] of before) {
    if (value === undefined) forgetSettingsStartingWith(key);
    else setSetting(key, value);
  }
});

const refusal = (work: () => unknown): string => {
  try { work(); } catch (e) { if (e instanceof CommandError) return e.code; throw e; }
  return 'allowed';
};

test('every service role runs on its main model until a person picks another one for it', () => {
  forgetSettingsStartingWith('service_');
  const task = { model: 'task-model', connectionId: 'task-account' };
  expect(serviceRun('writing')).toEqual(roleRun('lead'));
  expect(serviceRun('memory')).toEqual({ model: 'haiku', connectionId: roleRun('lead').connectionId });
  expect(serviceRun('lessons', task)).toEqual(task);
  expect(serviceRun('compaction', task)).toEqual(task);
  run(serviceModelSet, { role: 'lessons', model: SMALL }, operator);
  run(serviceModelSet, { role: 'compaction', model: SMALL, connection_id: endpoint.id }, operator);
  expect(serviceRun('lessons', task)).toEqual({ model: SMALL, connectionId: 'task-account' });
  expect(serviceRun('compaction', task)).toEqual({ model: SMALL, connectionId: endpoint.id });
  run(serviceModelSet, { role: 'compaction', model: '', connection_id: '' }, operator);
  expect(serviceRun('compaction', task)).toEqual(task);
});

test('the writing help asks the lead model, and the picked service model once one is set', async () => {
  forgetSettingsStartingWith('service_');
  models.length = 0;
  await run(assistRewrite, { text: 'some text', skill: 'proofread' }, operator);
  run(serviceModelSet, { role: 'writing', model: SMALL }, operator);
  await run(assistRewrite, { text: 'some text', skill: 'proofread' }, operator);
  expect(models).toEqual([MAIN, SMALL]);
});

test('a role that keeps the account of the run takes no account of its own', () => {
  expect(refusal(() => run(serviceModelSet, { role: 'lessons', model: SMALL, connection_id: endpoint.id }, operator))).toBe('invalid');
  expect(Object.entries(SERVICE_ROLES).filter(([, role]) => role.main === 'run').map(([name]) => name)).toContain('lessons');
});

test('the lead agent proposes a service model only as a draft, never by changing the setting itself', () => {
  forgetSettingsStartingWith('service_');
  expect(refusal(() => run(serviceModelSet, { role: 'writing', model: SMALL }, lead))).toBe('forbidden');
  expect(refusal(() => consentedTo('config.set', () => run(configSet, { key: 'service_writing_model', value: SMALL }, lead)))).toBe('forbidden');
  expect(serviceRun('writing')).toEqual(roleRun('lead'));
  const listed = run(configGet, { key: 'service_writing_model' }, lead);
  expect(listed[0]?.value).toBe('');
});

test('one command lists the model of every kind of work with its default and what empty means', () => {
  forgetSettingsStartingWith('service_');
  const rows = run(serviceModelList, {}, lead);
  expect(rows.map((row) => row.role)).toEqual(expect.arrayContaining(['terms', 'doubt', 'research', 'memory', 'writing']));
  expect(rows.find((row) => row.role === 'terms')).toMatchObject({ model: 'haiku', empty_means: 'off' });
  expect(rows.find((row) => row.role === 'doubt')).toMatchObject({ model: '', empty_means: 'the lead agent' });
  expect(rows.find((row) => row.role === 'research')).toMatchObject({ model: 'haiku', empty_means: 'the agent of the run' });
});

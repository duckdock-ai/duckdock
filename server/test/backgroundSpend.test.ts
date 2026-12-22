import { afterAll, expect, test } from 'bun:test';
import { createConnection, createProject, deleteConnection, forgetSettingsStartingWith, getConnection, replaceChunks, setConnection, setSetting } from '../src/db.js';
import { orm } from '../src/db/connection.js';
import { runs } from '../src/db/schema/index.js';
import { eq } from 'drizzle-orm';
import { checkConnection, seal } from '../src/agents/connections.js';
import { connectionSpend } from '../src/agents/connectionSpend.js';
import { rewriteFragment } from '../src/agents/assist.js';
import { fillTerms } from '../src/knowledge/terms.js';
import { serviceKeys } from '../src/settings/serviceRoles.shared.js';
import { BACKGROUND_KINDS, RUN_KIND } from '../src/db.js';
import { weekOf } from '../src/notify/week.js';
import { until } from './kit/wait.js';
import { dollarsOf } from '../src/agents/prices.js';
import { fakeServer, fakeServersArePaid } from './kit/server.js';

const MODEL = 'gpt-5-mini';
const IN = 1000;
const OUT = 100;
const TERMS_WITHIN_MS = 5000;
const server = fakeServer((request) => {
    const path = new URL(request.url).pathname;
    if (path.endsWith('/models')) return Response.json({ object: 'list', data: [{ id: MODEL, object: 'model', created: 0, owned_by: 'fake' }] });
    return Response.json({ id: 'c', object: 'chat.completion', created: 0, model: MODEL, choices: [{ index: 0, message: { role: 'assistant', content: 'ru: термин\nen: term' }, finish_reason: 'stop' }], usage: { prompt_tokens: IN, completion_tokens: OUT, total_tokens: IN + OUT } });
});
const own = createConnection({ name: 'Background', runtime: 'duckdock', provider: 'openai-compatible', auth: 'endpoint', base_url: `http://127.0.0.1:${server.port}/v1`, models: MODEL, secret: seal('key') });
setConnection(own.id, { ok: 1, checked: Date.now() });
const project = createProject({ name: 'Background spend', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const pricedAgain = fakeServersArePaid();
afterAll(() => { pricedAgain(); server.stop(); deleteConnection(own.id); forgetSettingsStartingWith('service_writing'); forgetSettingsStartingWith('knowledge_terms'); });
const rowsOf = (kind: string) => orm.select().from(runs).where(eq(runs.connection_id, own.id)).all().filter((row) => row.kind === kind);

test('a connection check records its spend on the connection as a background run', async () => {
  await checkConnection(own.id);
  const [row] = rowsOf(RUN_KIND.check);
  expect(row ? [row.tokens_in, row.tokens_out, row.model, row.status] : []).toEqual([IN, OUT, MODEL, 'ok']);
  expect(row?.weighted).toBeGreaterThan(0);
});

test('the writing help records its spend on the connection it ran through', async () => {
  setSetting(serviceKeys('writing').connection, own.id);
  setSetting(serviceKeys('writing').model, MODEL);
  await rewriteFragment({ text: 'Some text to improve.', skill: 'improve', markdown: true });
  expect(rowsOf(RUN_KIND.writing).map((row) => [row.tokens_in, row.tokens_out])).toEqual([[IN, OUT]]);
});

test('search terms for knowledge record their spend in the project of the page', async () => {
  setSetting('service_terms_connection', own.id);
  setSetting('service_terms_model', MODEL);
  replaceChunks({ project_id: project.id, source: 'pages', ref: 'page-1', title: 'A page', changed: Date.now() }, [{ section: 'Intro', part: 0, heading: 'Intro', text: 'What the page says.', hash: 'h1' }]);
  void fillTerms();
  const terms = await until(async () => { const done = rowsOf(RUN_KIND.terms).filter((row) => row.ended !== null && row.project_id === project.id); return done.length ? done : undefined; }, TERMS_WITHIN_MS, 'search terms runs');
  expect(terms.map((row) => [row.tokens_in, row.tokens_out, row.status])).toContainEqual([IN, OUT, 'ok']);
});

test('background runs count in the connection spend and show as one line in the week', () => {
  const c = getConnection(own.id);
  if (!c) throw new Error('gone');
  const counted = orm.select().from(runs).where(eq(runs.connection_id, own.id)).all().reduce((sum, row) => sum + row.weighted, 0);
  expect(counted).toBeGreaterThan(0);
  expect(connectionSpend(c).total).toBeCloseTo(dollarsOf(counted), 9);
  expect(BACKGROUND_KINDS).toEqual(expect.arrayContaining([RUN_KIND.check, RUN_KIND.writing, RUN_KIND.terms, RUN_KIND.memory, RUN_KIND.digest]));
  const names = weekOf(project.id).by_role.map((one) => one.name);
  expect(names).toContain('background');
  expect(names).not.toContain(RUN_KIND.terms);
});

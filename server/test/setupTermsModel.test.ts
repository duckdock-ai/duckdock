import { afterAll, expect, test } from 'bun:test';
import { createConnection, setConnection, setSetting } from '../src/db.js';
import { setupRead } from '../src/admin/setup.js';
import { run } from '../src/platform/command.js';
import { serviceKeys } from '../src/settings/serviceRoles.shared.js';

const LOCAL_MODEL = 'llama3.2:1b';
const ASKED_MODEL = 'haiku';

const ollama = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: (request) => (new URL(request.url).pathname.endsWith('/models') ? Response.json({ object: 'list', data: [{ id: LOCAL_MODEL, object: 'model', created: 0, owned_by: 'local' }] }) : new Response('not here', { status: 404 })),
});
afterAll(() => ollama.stop(true));

test('on a home with only a local model the setup names the model the search terms will really run on', async () => {
  const local = createConnection({ name: 'Ollama', runtime: 'duckdock', provider: 'ollama-openai', auth: 'endpoint', base_url: `http://127.0.0.1:${ollama.port}/v1`, models: LOCAL_MODEL });
  setConnection(local.id, { ok: 1, checked: Date.now() });
  setSetting(serviceKeys('terms').model, ASKED_MODEL);
  const status = await run(setupRead, {}, { kind: 'operator' });
  const terms = status.steps.find((step) => step.id === 'terms');
  expect(terms?.value).toContain(LOCAL_MODEL);
  expect(terms?.value).not.toContain(ASKED_MODEL);
});

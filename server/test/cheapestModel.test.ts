import { afterAll, expect, test } from 'bun:test';
import { createConnection, deleteConnection } from '../src/db.js';
import { placeService } from '../src/agents/ask.js';

const SERVED = ['gpt-5.5', 'gpt-6-luna', 'gpt-5.4-mini'];
const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: (request) => (new URL(request.url).pathname.endsWith('/models') ? Response.json({ object: 'list', data: SERVED.map((id) => ({ id, object: 'model', created: 0, owned_by: 'test' })) }) : new Response('not found', { status: 404 })) });

test('background work asked for a model the connection does not serve runs on its cheapest model, not its first', async () => {
  const connection = createConnection({ name: 'Compatible', runtime: 'duckdock', provider: 'openai-compatible', auth: 'endpoint', base_url: `http://127.0.0.1:${server.port}/v1`, models: SERVED.join(',') });
  try {
    const place = await placeService({ connectionId: connection.id, model: 'haiku' });
    expect(place.model).toBe('gpt-6-luna');
  } finally { deleteConnection(connection.id); }
});
afterAll(() => { void server.stop(true); });

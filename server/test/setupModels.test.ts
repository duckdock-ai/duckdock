import { afterAll, expect, test } from 'bun:test';
import { createConnection, deleteConnection, listConnections, setConnection, type Connection } from '../src/db.js';
import { setupRead } from '../src/admin/setup.js';
import { run } from '../src/platform/command.js';

const made: Connection[] = [];
afterAll(() => { for (const one of made) deleteConnection(one.id); });
function working(fields: Parameters<typeof createConnection>[0]): Connection {
  const one = createConnection(fields);
  made.push(one);
  return setConnection(one.id, { ok: 1, checked: Date.now() }) ?? one;
}

test('the setup lists every working model connection with its provider, not only the first one', async () => {
  const others = listConnections().filter((one) => one.ok);
  for (const other of others) setConnection(other.id, { ok: 0 });
  try {
    working({ name: 'Claude', runtime: 'claude-code', provider: 'claude', auth: 'api_key' });
    working({ name: 'Work key', runtime: 'codex', provider: 'chatgpt', auth: 'api_key' });
    const status = await run(setupRead, {}, { kind: 'operator' });
    const agent = status.steps.find((step) => step.id === 'agent');
    expect(agent?.state).toBe('done');
    expect(agent?.value).toBe('Claude, Work key · ChatGPT · OpenAI');
  } finally {
    for (const other of others) setConnection(other.id, { ok: 1 });
  }
});

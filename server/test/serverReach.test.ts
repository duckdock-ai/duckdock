import { expect, test } from 'bun:test';
import { reachServer, ServerUnreachable } from '../../web/src/platform/reach.js';

const answer = (status: number) => () => Promise.resolve(new Response(JSON.stringify({ error: 'said by DuckDock' }), { status }));

test('a request that never reaches the server is told apart from a sign-in failure', async () => {
  const refused = () => Promise.reject(new TypeError('Failed to fetch'));
  await expect(reachServer(refused)).rejects.toBeInstanceOf(ServerUnreachable);
});

test('a proxy in front of a stopped server counts as the server not answering', async () => {
  for (const status of [502, 503, 504]) await expect(reachServer(answer(status))).rejects.toBeInstanceOf(ServerUnreachable);
});

test('an answer of the server itself passes through, errors included', async () => {
  for (const status of [200, 401, 403, 500]) expect((await reachServer(answer(status))).status).toBe(status);
});

test('a request the page cancelled is not taken for a stopped server', async () => {
  const cancelled = () => Promise.reject(new DOMException('The operation was aborted.', 'AbortError'));
  await expect(reachServer(cancelled)).rejects.toHaveProperty('name', 'AbortError');
});

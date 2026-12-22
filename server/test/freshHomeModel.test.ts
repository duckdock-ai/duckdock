import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

const SCRIPT = join(import.meta.dir, 'kit', 'freshHomeTask.ts');
const RUN_WITHIN_MS = 60_000;
const chunk = (delta: unknown, finish: string | null = null) => ({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'own-model', choices: [{ index: 0, delta, finish_reason: finish }] });
const USAGE = { id: 'c', object: 'chat.completion.chunk', created: 1, model: 'own-model', choices: [], usage: { prompt_tokens: 100, completion_tokens: 7, total_tokens: 107 } };
const sse = (chunks: unknown[]) => new Response(chunks.map((one) => `data: ${JSON.stringify(one)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
const asked: string[] = [];
const streamed = z.object({ stream: z.literal(true) });
const server = Bun.serve({
  hostname: '127.0.0.1', port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/asked') return Response.json(asked.some((one) => one.includes('Write HELLO.md')));
    if (path.endsWith('/models')) return Response.json({ data: [{ id: 'own-model', object: 'model' }] });
    if (!path.endsWith('/chat/completions')) return new Response('not here', { status: 404 });
    const body = await request.text();
    asked.push(body);
    if (!streamed.safeParse(JSON.parse(body)).success) return Response.json({ id: 'c', object: 'chat.completion', created: 1, model: 'own-model', choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }], usage: USAGE.usage });
    return sse([chunk({ content: 'Done.' }), chunk({}, 'stop'), USAGE]);
  },
});
afterAll(() => { void server.stop(true); });

const reported = z.object({ before: z.array(z.string()), agents: z.array(z.object({ name: z.string(), runtime: z.string(), connection_id: z.string().nullable() })) });

test('a fresh home with only an OpenAI-compatible connection sends the first task of a built-in agent to that connection', async () => {
  const home = mkdtempSync(join(tmpdir(), 'duckdock-fresh-home-'));
  const child = Bun.spawn([process.execPath, SCRIPT], { env: { ...process.env, DUCKDOCK_HOME: home, FAKE_MODEL_URL: `http://127.0.0.1:${server.port}` }, stdout: 'pipe', stderr: 'pipe' });
  const out = await new Response(child.stdout).text();
  expect(await child.exited).toBe(0);
  const seen = reported.parse(JSON.parse(out.trim().split('\n').at(-1) ?? '{}'));
  expect(seen.before).toEqual([]);
  expect(seen.agents.map((a) => a.runtime)).toEqual(['', '', '']);
  expect(asked.some((one) => one.includes('Write HELLO.md'))).toBe(true);
}, RUN_WITHIN_MS);

import { afterAll, beforeAll, expect, test } from 'bun:test';
import { z } from 'zod';
import { startApp, type App } from './kit/app.js';

const STREAMS_PAST_THE_LISTENER_LIMIT = 110;
const TEST_MS = 30_000;
const LEAK_WARNING = 'MaxListenersExceededWarning';

let instance: App;
const warnings: string[] = [];
process.on('warning', (warning) => { warnings.push(warning.name); });
beforeAll(async () => { instance = await startApp(); });
afterAll(async () => { await instance.stop(); });

test('every closed event stream lets go of the events it listened to', async () => {
  const key = (await Bun.file(`${instance.home}/local.key`).text()).trim();
  for (let opened = 0; opened < STREAMS_PAST_THE_LISTENER_LIMIT; opened += 1) {
    const closing = new AbortController();
    const stream = await fetch(`${instance.url}/api/stream`, { headers: { 'x-duckdock-local': key }, signal: closing.signal });
    expect(stream.ok).toBe(true);
    closing.abort();
  }
  await instance.call('people.list', {}, z.unknown());
  expect(warnings).not.toContain(LEAK_WARNING);
}, TEST_MS);

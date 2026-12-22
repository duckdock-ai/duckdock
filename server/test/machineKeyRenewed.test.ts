import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startInstance, type Instance } from './kit/instance.js';

const TEST_WITHIN_MS = 60_000;
const UNAUTHORIZED = 401;
const RENEWING_MIGRATION = '20261215120100_renew_local_key';
const KEY_BEFORE_THE_UPGRADE = 'the-key-that-was-also-the-browser-cookie';
let instance: Instance;

const keyFile = () => join(instance.home, 'local.key');
const keyNow = () => readFileSync(keyFile(), 'utf8').trim();
const askWith = (key: string) => fetch(`${instance.url}/api/state`, { headers: { 'x-duckdock-local': key } });

beforeAll(async () => { instance = await startInstance(); }, TEST_WITHIN_MS);
afterAll(async () => { await instance.stop(); });

test('upgrading from a version whose browser cookie was the key of the machine replaces that key once', async () => {
  writeFileSync(keyFile(), KEY_BEFORE_THE_UPGRADE);
  const database = new Database(join(instance.home, 'duckdock.db'));
  database.prepare('DELETE FROM migration WHERE id = ?').run(RENEWING_MIGRATION);
  database.close();
  await instance.restart();
  const renewed = keyNow();
  expect(renewed).not.toBe(KEY_BEFORE_THE_UPGRADE);
  expect((await askWith(KEY_BEFORE_THE_UPGRADE)).status).toBe(UNAUTHORIZED);
  expect((await askWith(renewed)).ok).toBe(true);
  await instance.restart();
  expect(keyNow()).toBe(renewed);
}, TEST_WITHIN_MS);

import { afterAll, beforeAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { MAX_INPUT_FILE_BYTES, MAX_INPUT_FILE_MIB, MAX_REQUEST_BYTES } from '../src/fields/uploads.shared.js';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';

const TEST_MS = 120_000;
const PICTURE_TOO_LARGE_BYTES = 6_000_000;
const OVER_THE_REQUEST_LIMIT = MAX_REQUEST_BYTES + 1;
const idShape = z.object({ id: z.string() });

let instance: Instance;
let repo: string;
let projectId: string;
beforeAll(async () => {
  instance = await startInstance();
  repo = repository({ 'README.md': 'uploads\n' });
  projectId = (await instance.call('project.create', { repo_path: repo, name: 'Uploads' }, idShape)).id;
}, TEST_MS);
afterAll(async () => { await instance.stop(); rmSync(repo, { recursive: true, force: true }); });

const key = async () => (await Bun.file(`${instance.home}/local.key`).text()).trim();
const sendFile = async (bytes: Uint8Array<ArrayBuffer>) => {
  const form = new FormData();
  form.set('file', new File([bytes], 'big.bin'));
  return fetch(`${instance.url}/api/projects/${projectId}/files`, { method: 'POST', headers: { 'x-duckdock-local': await key() }, body: form });
};

test('a file as large as the start form promises is kept, and one byte more is refused with the limit named', async () => {
  const kept = await sendFile(new Uint8Array(MAX_INPUT_FILE_BYTES));
  expect(kept.status).toBe(200);
  const refused = await sendFile(new Uint8Array(MAX_INPUT_FILE_BYTES + 1));
  expect(refused.status).toBe(400);
  expect(await refused.text()).toContain(`${MAX_INPUT_FILE_MIB} MiB`);
}, TEST_MS);

test('a request past the limit is refused before it is read', async () => {
  const refused = await fetch(`${instance.url}/api/projects/${projectId}/files`, { method: 'POST', headers: { 'x-duckdock-local': await key(), 'content-type': 'application/octet-stream' }, body: new Uint8Array(OVER_THE_REQUEST_LIMIT) });
  expect(refused.status).toBe(413);
}, TEST_MS);

test('a picture too large for a page is refused in words with its limit', async () => {
  const refused = await fetch(`${instance.url}/api/files`, { method: 'POST', headers: { 'x-duckdock-local': await key(), 'content-type': 'application/json' }, body: JSON.stringify({ type: 'image/png', data: Buffer.alloc(PICTURE_TOO_LARGE_BYTES).toString('base64') }) });
  expect(refused.status).toBe(400);
  expect(await refused.json()).toEqual({ error: 'The picture is empty or larger than 5 MiB.' });
}, TEST_MS);

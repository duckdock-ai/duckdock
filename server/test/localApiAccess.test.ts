import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { z } from 'zod';
import { repository, startInstance, type Instance } from './instance.js';

const TEST_WITHIN_MS = 30_000;
let instance: Instance;
let projectId = '';
let key = '';

interface Sent { method: string; path: string; headers?: Record<string, string>; body?: string }
interface Answer { status: number; headers: Record<string, string | string[] | undefined>; text: string }

function send(sent: Sent): Promise<Answer> {
  const url = new URL(instance.url);
  return new Promise((resolve, reject) => {
    const req = request({ host: url.hostname, port: url.port, method: sent.method, path: sent.path, headers: sent.headers ?? {} }, (res) => {
      let text = '';
      res.on('data', (chunk: Buffer) => { text += chunk.toString(); });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end(sent.body);
  });
}

const json = { 'content-type': 'application/json' };
const cookieOf = (answer: Answer) => [answer.headers['set-cookie'] ?? []].flat().map((line) => line.split(';')[0]).join('; ');

beforeAll(async () => {
  instance = await startInstance();
  key = readFileSync(join(instance.home, 'local.key'), 'utf8').trim();
  projectId = (await instance.call('project.create', { repo_path: repository({ 'a.txt': 'a' }) }, z.object({ id: z.string() }))).id;
}, TEST_WITHIN_MS);
afterAll(async () => { await instance.stop(); });

test('a caller without the key of this machine changes nothing in local mode', async () => {
  const changed = await send({ method: 'PATCH', path: `/api/projects/${projectId}`, headers: json, body: JSON.stringify({ isolation: 'off' }) });
  expect(changed.status).toBe(401);
  const read = await send({ method: 'GET', path: '/api/state' });
  expect(read.status).toBe(401);
  const project = await instance.get('/api/state', z.object({ projects: z.array(z.object({ id: z.string(), isolation: z.string() })) }));
  expect(project.projects.find((p) => p.id === projectId)?.isolation).not.toBe('off');
}, TEST_WITHIN_MS);

test('the stream and the run connection need the key too', async () => {
  expect((await send({ method: 'GET', path: '/api/stream' })).status).toBe(401);
  expect((await send({ method: 'POST', path: '/mcp', headers: { ...json, host: 'rebind.evil.example' }, body: '{}' })).status).toBe(403);
}, TEST_WITHIN_MS);

test('a request from another site is refused even with the key', async () => {
  const before = await instance.get('/api/state', z.object({ tasks: z.array(z.object({ id: z.string() })) }));
  const forged = await send({ method: 'POST', path: '/api/tasks', headers: { origin: 'https://evil.example', host: `evil.example:${new URL(instance.url).port}`, 'content-type': 'text/plain', 'x-duckdock-local': key }, body: JSON.stringify({ project_id: projectId, title: 'from another site' }) });
  expect(forged.status).toBe(403);
  const otherPort = await send({ method: 'POST', path: '/api/tasks', headers: { ...json, origin: 'http://127.0.0.1:1', 'x-duckdock-local': key }, body: JSON.stringify({ project_id: projectId, title: 'from another local page' }) });
  expect(otherPort.status).toBe(403);
  const plain = await send({ method: 'POST', path: '/api/tasks', headers: { 'content-type': 'text/plain', cookie: `duckdock_local=${key}` }, body: JSON.stringify({ project_id: projectId, title: 'a simple request' }) });
  expect(plain.status).toBe(403);
  const after = await instance.get('/api/state', z.object({ tasks: z.array(z.object({ id: z.string() })) }));
  expect(after.tasks.length).toBe(before.tasks.length);
}, TEST_WITHIN_MS);

test('a name that is not this machine cannot read DuckDock', async () => {
  const rebound = await send({ method: 'GET', path: '/api/state', headers: { host: 'rebind.evil.example', 'x-duckdock-local': key } });
  expect(rebound.status).toBe(403);
  const own = await send({ method: 'GET', path: '/api/state', headers: { host: `localhost:${new URL(instance.url).port}`, 'x-duckdock-local': key } });
  expect(own.status).toBe(200);
}, TEST_WITHIN_MS);

test('the sign-in link gives the browser a cookie once', async () => {
  const link = await send({ method: 'POST', path: '/api/people/owner-link', headers: { ...json, 'x-duckdock-local': key }, body: '{}' });
  const path = z.object({ path: z.string() }).parse(JSON.parse(link.text)).path;
  const code = path.split('/').pop() ?? '';
  expect(path.startsWith('/open/')).toBe(true);
  const port = new URL(instance.url).port;
  const page = { origin: `http://127.0.0.1:${port}`, 'x-duckdock-request': '1', ...json };
  const opened = await send({ method: 'POST', path: '/api/session/local', headers: page, body: JSON.stringify({ code }) });
  expect(opened.status).toBe(200);
  const cookie = cookieOf(opened);
  expect(cookie).toContain('duckdock_local=');
  expect([opened.headers['set-cookie'] ?? []].flat().join(';').toLowerCase()).toContain('httponly');
  expect((await send({ method: 'GET', path: '/api/state', headers: { cookie } })).status).toBe(200);
  expect((await send({ method: 'POST', path: '/api/session/local', headers: page, body: JSON.stringify({ code }) })).status).toBe(401);
  expect((await send({ method: 'POST', path: '/api/session/local', headers: page, body: JSON.stringify({ key: 'wrong' }) })).status).toBe(401);
  const pasted = await send({ method: 'POST', path: '/api/session/local', headers: page, body: JSON.stringify({ key }) });
  expect(cookieOf(pasted)).toContain('duckdock_local=');
}, TEST_WITHIN_MS);

test('the page served to anyone carries no key', async () => {
  const session = await send({ method: 'GET', path: '/api/session' });
  expect(session.status).toBe(200);
  expect(session.text).not.toContain(key);
  expect(JSON.parse(session.text)).toMatchObject({ mode: 'local', signed_in: false });
}, TEST_WITHIN_MS);

const pageHeaders = () => ({ origin: `http://127.0.0.1:${new URL(instance.url).port}`, 'x-duckdock-request': '1', ...json });
const signInByKey = (headers: Record<string, string> = {}) => send({ method: 'POST', path: '/api/session/local', headers: { ...pageHeaders(), ...headers }, body: JSON.stringify({ key }) });

test('the browser cookie is its own credential, never the key of this machine', async () => {
  const cookie = cookieOf(await signInByKey());
  expect(cookie).toContain('duckdock_local=');
  expect(cookie).not.toContain(key);
  expect((await send({ method: 'GET', path: '/api/state', headers: { cookie } })).status).toBe(200);
  expect((await send({ method: 'GET', path: '/api/state', headers: { 'x-duckdock-local': cookie.split('=')[1] ?? '' } })).status).toBe(401);
}, TEST_WITHIN_MS);

test('signing out ends that browser credential', async () => {
  const cookie = cookieOf(await signInByKey());
  expect((await send({ method: 'POST', path: '/api/logout', headers: { ...pageHeaders(), cookie } })).status).toBe(200);
  expect((await send({ method: 'GET', path: '/api/state', headers: { cookie } })).status).toBe(401);
}, TEST_WITHIN_MS);

test('the browser cookie is Secure behind https only', async () => {
  const flags = (answer: Answer) => [answer.headers['set-cookie'] ?? []].flat().join(';').toLowerCase();
  expect(flags(await signInByKey({ 'x-forwarded-proto': 'https' }))).toContain('secure');
  expect(flags(await signInByKey())).not.toContain('secure');
}, TEST_WITHIN_MS);

test('only loopback addresses and configured names count as this machine', async () => {
  const port = new URL(instance.url).port;
  const read = (host: string) => send({ method: 'GET', path: '/api/state', headers: { host, 'x-duckdock-local': key } }).then((answer) => answer.status);
  expect(await read(`10.0.0.5:${port}`)).toBe(403);
  expect(await read(`192.168.1.20:${port}`)).toBe(403);
  expect(await read(`127.0.0.1:${port}`)).toBe(200);
  expect(await read(`[::1]:${port}`)).toBe(200);
}, TEST_WITHIN_MS);

test('the desktop window gets a browser credential of its own', async () => {
  const { browserCredential } = await import('../../desktop/src/app/credential.js');
  const value = await browserCredential(instance.url, key);
  expect(value).not.toBe(key);
  expect((await send({ method: 'GET', path: '/api/state', headers: { cookie: `duckdock_local=${value}` } })).status).toBe(200);
}, TEST_WITHIN_MS);

test('the sign-in screen learns the command and the key file, never the key', async () => {
  const session = await send({ method: 'GET', path: '/api/session' });
  const open = z.object({ open: z.object({ command: z.string(), key_file: z.string() }) }).parse(JSON.parse(session.text)).open;
  expect(open.command).toBe(`DUCKDOCK_HOME=${instance.home} DUCKDOCK_PORT=${new URL(instance.url).port} duckdock dashboard`);
  expect(open.key_file).toBe(join(instance.home, 'local.key'));
  expect(session.text).not.toContain(key);
}, TEST_WITHIN_MS);

test('a wrong pasted key is told apart from a missing sign-in', async () => {
  const wrong = await send({ method: 'POST', path: '/api/session/local', headers: pageHeaders(), body: JSON.stringify({ key: 'not-the-key' }) });
  expect(wrong.status).toBe(401);
  expect(JSON.parse(wrong.text).error).toContain('not the key of this machine');
}, TEST_WITHIN_MS);

test('the sign-in screen answers in the language of the browser, not of the server', async () => {
  const russian = await send({ method: 'POST', path: '/api/session/local', headers: { ...pageHeaders(), 'accept-language': 'ru-RU,ru;q=0.9' }, body: JSON.stringify({ key: 'not-the-key' }) });
  expect(JSON.parse(russian.text).error).toContain('Это не ключ этой машины');
  const english = await send({ method: 'POST', path: '/api/session/local', headers: { ...pageHeaders(), 'accept-language': 'en' }, body: JSON.stringify({ key: 'not-the-key' }) });
  expect(JSON.parse(english.text).error).toContain('not the key of this machine');
  const session = z.object({}).passthrough().parse(JSON.parse((await send({ method: 'GET', path: '/api/session' })).text));
  expect(session).not.toHaveProperty('language');
}, TEST_WITHIN_MS);

test('the owner sees each signed-in browser and can sign one out', async () => {
  const cookie = cookieOf(await signInByKey());
  const listed = z.object({ key_file: z.string(), browsers: z.array(z.object({ id: z.string(), created: z.number(), last_used: z.number(), current: z.boolean() })) });
  const before = listed.parse(JSON.parse((await send({ method: 'GET', path: '/api/people/browsers', headers: { cookie } })).text));
  expect(before.key_file).toBe(join(instance.home, 'local.key'));
  const mine = before.browsers.find((b) => b.current);
  expect(mine?.created).toBeGreaterThan(0);
  expect(mine?.last_used).toBeGreaterThan(0);
  const other = cookieOf(await signInByKey());
  const otherId = listed.parse(JSON.parse((await send({ method: 'GET', path: '/api/people/browsers', headers: { cookie: other } })).text)).browsers.find((b) => b.current)?.id ?? '';
  const out = await send({ method: 'POST', path: '/api/commands/people.forgetBrowser', headers: { ...pageHeaders(), cookie }, body: JSON.stringify({ id: otherId }) });
  expect(out.status).toBe(200);
  expect((await send({ method: 'GET', path: '/api/state', headers: { cookie: other } })).status).toBe(401);
  expect((await send({ method: 'GET', path: '/api/state', headers: { cookie } })).status).toBe(200);
}, TEST_WITHIN_MS);

test('a page under a name that is not this machine cannot press Open DuckDock', async () => {
  const pressed = await send({ method: 'POST', path: '/api/session/open-browser', headers: { ...pageHeaders(), host: `10.0.0.5:${new URL(instance.url).port}` }, body: '{}' });
  expect(pressed.status).toBe(403);
}, TEST_WITHIN_MS);

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TOKEN_PERMISSIONS, appJwt, tokenPermissions, touchesWorkflows, basicHeader, mintToken, openPull, pushEnv, readBotEnv, readKey, redact, revokeToken } from '../../scripts/bot-github.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const NOW = 1_800_000_000;
const INSTALLATION = 77;
const FAKE_TOKEN = 'ghs_fake_installation_token';
const repository = { owner: 'duckdock-ai', name: 'duckdock' };

type Seen = { method: string; path: string; authorization: string | null; body: unknown };
const seen: Seen[] = [];
let pullStatus = 201;
let server: ReturnType<typeof Bun.serve>;
let api = '';

const decode = (part: string | undefined): unknown => JSON.parse(Buffer.from(part ?? '', 'base64url').toString('utf8'));

beforeAll(() => {
  server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const text = await req.text();
      seen.push({ method: req.method, path: `${url.pathname}${url.search}`, authorization: req.headers.get('authorization'), body: text ? JSON.parse(text) : null });
      if (url.pathname === '/repos/duckdock-ai/duckdock/installation') return Response.json({ id: INSTALLATION });
      if (url.pathname === `/app/installations/${INSTALLATION}/access_tokens`) return Response.json({ token: FAKE_TOKEN, expires_at: '2027-01-15T08:00:00Z' }, { status: 201 });
      if (url.pathname === '/repos/duckdock-ai/duckdock/pulls' && req.method === 'POST') return pullStatus === 201 ? Response.json({ html_url: 'https://github.com/duckdock-ai/duckdock/pull/9', user: { login: 'duckdock-ai[bot]' } }, { status: 201 }) : Response.json({ message: 'Validation Failed' }, { status: pullStatus });
      if (url.pathname === '/repos/duckdock-ai/duckdock/pulls') return Response.json([{ html_url: 'https://github.com/duckdock-ai/duckdock/pull/8', user: { login: 'duckdock-ai[bot]' } }]);
      if (url.pathname === '/installation/token') return new Response(null, { status: 204 });
      return Response.json({ message: 'Not Found' }, { status: 404 });
    },
  });
  api = `http://127.0.0.1:${server.port}`;
});

afterAll(() => server.stop(true));

describe('bot pull requests', () => {
  test('the app JWT is RS256, signed by the key, issued by the App ID, within ten minutes', () => {
    const jwt = appJwt('123456', privateKey, NOW);
    const [header, claims, signature] = jwt.split('.');
    expect(decode(header)).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(decode(claims)).toEqual({ iss: '123456', iat: NOW - 60, exp: NOW + 540 });
    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${header}.${claims}`);
    expect(verifier.verify(publicKey, Buffer.from(signature ?? '', 'base64url'))).toBe(true);
  });

  test('the token is minted for this repository only, with contents and pull requests write', async () => {
    seen.length = 0;
    const minted = await mintToken({ api, jwt: 'the-jwt', repository, permissions: TOKEN_PERMISSIONS });
    expect(minted.token).toBe(FAKE_TOKEN);
    expect(seen).toEqual([
      { method: 'GET', path: '/repos/duckdock-ai/duckdock/installation', authorization: 'Bearer the-jwt', body: null },
      { method: 'POST', path: `/app/installations/${INSTALLATION}/access_tokens`, authorization: 'Bearer the-jwt', body: { repositories: ['duckdock'], permissions: TOKEN_PERMISSIONS } },
    ]);
    expect(TOKEN_PERMISSIONS).toEqual({ contents: 'write', pull_requests: 'write' });
  });

  test('commits that leave the workflows alone get no workflows write', () => {
    const files = ['evals/src/worker.ts', '.github/WORKFLOWS.md', '.github/actions/setup/action.yml'];
    expect(touchesWorkflows(files)).toBe(false);
    expect(tokenPermissions(files)).toEqual({ contents: 'write', pull_requests: 'write' });
    expect(tokenPermissions([])).toEqual({ contents: 'write', pull_requests: 'write' });
  });

  test('commits that change a workflow get workflows write on top, and it reaches the token request', async () => {
    const files = ['evals/README.md', '.github/workflows/check.yml'];
    expect(touchesWorkflows(files)).toBe(true);
    const permissions = tokenPermissions(files);
    expect(permissions).toEqual({ contents: 'write', pull_requests: 'write', workflows: 'write' });
    seen.length = 0;
    await mintToken({ api, jwt: 'the-jwt', repository, permissions });
    expect(seen.at(-1)?.body).toEqual({ repositories: ['duckdock'], permissions: { contents: 'write', pull_requests: 'write', workflows: 'write' } });
  });

  test('the pull request is opened with the installation token and names its author', async () => {
    seen.length = 0;
    pullStatus = 201;
    const pull = await openPull({ api, token: FAKE_TOKEN, repository, head: 'chore/x', base: 'main', title: 'chore: x', body: 'Body' });
    expect(pull).toEqual({ url: 'https://github.com/duckdock-ai/duckdock/pull/9', author: 'duckdock-ai[bot]' });
    expect(seen).toEqual([{ method: 'POST', path: '/repos/duckdock-ai/duckdock/pulls', authorization: `Bearer ${FAKE_TOKEN}`, body: { title: 'chore: x', head: 'chore/x', base: 'main', body: 'Body' } }]);
  });

  test('an open pull request for the branch is returned instead of a second one', async () => {
    seen.length = 0;
    pullStatus = 422;
    const pull = await openPull({ api, token: FAKE_TOKEN, repository, head: 'chore/x', base: 'main', title: 'chore: x', body: '' });
    expect(pull.url).toBe('https://github.com/duckdock-ai/duckdock/pull/8');
    expect(seen[1]?.path).toBe('/repos/duckdock-ai/duckdock/pulls?state=open&head=duckdock-ai%3Achore%2Fx');
  });

  test('another refusal is an error', async () => {
    pullStatus = 403;
    await expect(openPull({ api, token: FAKE_TOKEN, repository, head: 'chore/x', base: 'main', title: 'chore: x', body: '' })).rejects.toThrow('answered 403');
  });

  test('the token is revoked with itself', async () => {
    seen.length = 0;
    await revokeToken(api, FAKE_TOKEN);
    expect(seen).toEqual([{ method: 'DELETE', path: '/installation/token', authorization: `Bearer ${FAKE_TOKEN}`, body: null }]);
  });

  test('git gets the token as a header of github.com for one command, with no credential helper', () => {
    const env = pushEnv(FAKE_TOKEN);
    expect(env).toEqual({ GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'credential.helper', GIT_CONFIG_VALUE_0: '', GIT_CONFIG_KEY_1: 'http.https://github.com/.extraheader', GIT_CONFIG_VALUE_1: basicHeader(FAKE_TOKEN) });
    expect(basicHeader(FAKE_TOKEN)).toBe(`Authorization: Basic ${Buffer.from(`x-access-token:${FAKE_TOKEN}`).toString('base64')}`);
    expect(redact(`header ${basicHeader(FAKE_TOKEN)} and ${FAKE_TOKEN}`, FAKE_TOKEN)).not.toContain(FAKE_TOKEN);
  });

  test('the environment needs a numeric App ID and a key file', () => {
    expect(readBotEnv({ DUCKDOCK_BOT_APP_ID: '123', DUCKDOCK_BOT_KEY_FILE: '/k.pem' })).toEqual({ appId: '123', keyFile: '/k.pem' });
    expect(() => readBotEnv({ DUCKDOCK_BOT_APP_ID: 'Iv23li', DUCKDOCK_BOT_KEY_FILE: '/k.pem' })).toThrow('DUCKDOCK_BOT_APP_ID: set it to the numeric App ID');
    expect(() => readBotEnv({ DUCKDOCK_BOT_APP_ID: '123' })).toThrow('DUCKDOCK_BOT_KEY_FILE');
  });

  test('a key file others can read is refused', () => {
    const folder = mkdtempSync(join(tmpdir(), 'bot-key-'));
    const file = join(folder, 'key');
    writeFileSync(file, privateKey);
    chmodSync(file, 0o644);
    expect(() => readKey(file)).toThrow('chmod 600');
    chmodSync(file, 0o600);
    expect(readKey(file)).toBe(privateKey);
    rmSync(folder, { recursive: true, force: true });
  });
});

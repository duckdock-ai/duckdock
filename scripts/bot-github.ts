import { createPrivateKey, createSign } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { z } from 'zod';

export const GITHUB_API = 'https://api.github.com';
export const GITHUB_SITE = 'https://github.com';
export const TOKEN_PERMISSIONS = { contents: 'write', pull_requests: 'write' } as const;
export const WORKFLOWS_FOLDER = '.github/workflows/';
export type TokenPermissions = Readonly<Record<string, 'write'>>;

export const touchesWorkflows = (files: string[]): boolean => files.some((file) => file.startsWith(WORKFLOWS_FOLDER));
export const tokenPermissions = (files: string[]): TokenPermissions => (touchesWorkflows(files) ? { ...TOKEN_PERMISSIONS, workflows: 'write' } : TOKEN_PERMISSIONS);
const API_VERSION = '2022-11-28';
const CLOCK_SKEW_SECONDS = 60;
const JWT_LIFETIME_SECONDS = 540;
const REQUEST_TIMEOUT_MS = 15_000;
const KEY_OTHERS_MASK = 0o077;
const PULL_EXISTS = 422;
const GIT_TOKEN_USER = 'x-access-token';

const APP_ID_NEEDED = 'set it to the numeric App ID of the DuckDock GitHub App';
const KEY_FILE_NEEDED = 'set it to the path of the app private key (.pem)';
export const BotEnv = z.object({
  DUCKDOCK_BOT_APP_ID: z.string({ error: APP_ID_NEEDED }).trim().regex(/^\d+$/, APP_ID_NEEDED),
  DUCKDOCK_BOT_KEY_FILE: z.string({ error: KEY_FILE_NEEDED }).trim().min(1, KEY_FILE_NEEDED),
});
export type BotSettings = { appId: string; keyFile: string };

export function readBotEnv(env: Record<string, string | undefined>): BotSettings {
  const parsed = BotEnv.safeParse(env);
  if (!parsed.success) throw new Error(parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('\n'));
  return { appId: parsed.data.DUCKDOCK_BOT_APP_ID, keyFile: parsed.data.DUCKDOCK_BOT_KEY_FILE };
}

export function readKey(path: string): string {
  const mode = statSync(path).mode;
  if ((mode & KEY_OTHERS_MASK) !== 0) throw new Error(`${path} is readable by other users; run chmod 600 on it`);
  return readFileSync(path, 'utf8');
}

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

export function appJwt(appId: string, key: string, nowSeconds: number): string {
  const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({ iss: appId, iat: nowSeconds - CLOCK_SKEW_SECONDS, exp: nowSeconds + JWT_LIFETIME_SECONDS })}`;
  const privateKey = createPrivateKey(key);
  if (privateKey.asymmetricKeyType !== 'rsa') throw new Error('The app private key is not an RSA key');
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  return `${unsigned}.${signer.sign(privateKey).toString('base64url')}`;
}

export type Repository = { owner: string; name: string };
type Call = { api: string; bearer: string; method: 'GET' | 'POST' | 'DELETE'; path: string; body?: unknown };

async function request(call: Call): Promise<{ status: number; json: unknown }> {
  const response = await fetch(`${call.api}${call.path}`, {
    method: call.method,
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: { authorization: `Bearer ${call.bearer}`, accept: 'application/vnd.github+json', 'x-github-api-version': API_VERSION, ...(call.body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(call.body === undefined ? {} : { body: JSON.stringify(call.body) }),
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null };
}

async function expect<T>(call: Call, schema: z.ZodType<T>): Promise<T> {
  const { status, json } = await request(call);
  const parsed = schema.safeParse(json);
  if (status >= 300 || !parsed.success) throw new Error(`${call.method} ${call.path} answered ${status}: ${JSON.stringify(json)}`);
  return parsed.data;
}

const Installation = z.object({ id: z.number().int().positive() });
const Token = z.object({ token: z.string().min(1), expires_at: z.string() });

export async function mintToken(input: { api: string; jwt: string; repository: Repository; permissions: TokenPermissions }): Promise<{ token: string; expiresAt: string }> {
  const { api, jwt, repository, permissions } = input;
  const installation = await expect({ api, bearer: jwt, method: 'GET', path: `/repos/${repository.owner}/${repository.name}/installation` }, Installation);
  const minted = await expect({ api, bearer: jwt, method: 'POST', path: `/app/installations/${installation.id}/access_tokens`, body: { repositories: [repository.name], permissions } }, Token);
  return { token: minted.token, expiresAt: minted.expires_at };
}

export async function revokeToken(api: string, token: string): Promise<void> {
  await request({ api, bearer: token, method: 'DELETE', path: '/installation/token' });
}

const Pull = z.object({ html_url: z.string(), user: z.object({ login: z.string() }) });
export type PullRequest = { url: string; author: string };
export type PullInput = { api: string; token: string; repository: Repository; head: string; base: string; title: string; body: string };

export async function openPull(input: PullInput): Promise<PullRequest> {
  const { api, token, repository, head, base, title, body } = input;
  const path = `/repos/${repository.owner}/${repository.name}/pulls`;
  const created = await request({ api, bearer: token, method: 'POST', path, body: { title, head, base, body } });
  const parsed = Pull.safeParse(created.json);
  if (created.status < 300 && parsed.success) return { url: parsed.data.html_url, author: parsed.data.user.login };
  if (created.status !== PULL_EXISTS) throw new Error(`POST ${path} answered ${created.status}: ${JSON.stringify(created.json)}`);
  const open = await expect({ api, bearer: token, method: 'GET', path: `${path}?state=open&head=${encodeURIComponent(`${repository.owner}:${head}`)}` }, z.array(Pull));
  const existing = open[0];
  if (!existing) throw new Error(`POST ${path} answered ${created.status}: ${JSON.stringify(created.json)}`);
  return { url: existing.html_url, author: existing.user.login };
}

export const basicHeader = (token: string) => `Authorization: Basic ${Buffer.from(`${GIT_TOKEN_USER}:${token}`).toString('base64')}`;

export function pushEnv(token: string): Record<string, string> {
  return {
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'credential.helper',
    GIT_CONFIG_VALUE_0: '',
    GIT_CONFIG_KEY_1: `http.${GITHUB_SITE}/.extraheader`,
    GIT_CONFIG_VALUE_1: basicHeader(token),
  };
}

export function redact(text: string, token: string): string {
  return [basicHeader(token), Buffer.from(`${GIT_TOKEN_USER}:${token}`).toString('base64'), token].reduce((clean, secret) => clean.split(secret).join('[redacted]'), text);
}

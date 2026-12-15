import { randomBytes } from 'node:crypto';
import type { Context } from 'hono';
import { connectionEnv, NO_KEY, open } from '../agents/connections.js';
import { getConnection, type Connection } from '../db.js';
import { HTTP, localUrl } from '../platform/http.js';
import { m } from '../platform/i18n.js';

export const MODEL_PROXY_PATH = '/model';
const TOKEN_BYTES = 32;
const MODEL_PATHS = new Set(['/v1/messages', '/v1/messages/count_tokens', '/v1/responses', '/v1/chat/completions', '/v1/models']);
const UPSTREAM: Partial<Record<string, string>> = { 'claude-code': 'https://api.anthropic.com', codex: 'https://api.openai.com' };
const DROPPED = ['host', 'authorization', 'x-api-key', 'content-length', 'connection', 'proxy-authorization', 'accept-encoding'];
const DECODED = ['content-encoding', 'content-length', 'transfer-encoding'];

interface Lent { connectionId: string; runtime: string }
const lent = new Map<string, Lent>();

export class KeyStaysOut extends Error {}

export const proxiable = (c: Connection): boolean => c.auth === 'api_key' || c.auth === 'endpoint';

function upstreamOf(c: Connection, runtime: string): string {
  const base = c.auth === 'endpoint' ? c.base_url : UPSTREAM[runtime];
  if (!base) throw new KeyStaysOut(m().modelProxyNoUpstream(c.name));
  return base.replace(/\/+$/, '');
}

function proxiedEnv(c: Connection, runtime: string, token: string): Record<string, string> {
  const base = localUrl(`${MODEL_PROXY_PATH}/${token}`);
  if (runtime === 'codex') return { OPENAI_API_KEY: token, OPENAI_BASE_URL: `${base}/v1` };
  const own = c.auth === 'endpoint' ? connectionEnv(c) : {};
  return { ...own, ANTHROPIC_BASE_URL: base, ANTHROPIC_API_KEY: c.auth === 'endpoint' ? '' : token, ...(c.auth === 'endpoint' ? { ANTHROPIC_AUTH_TOKEN: token } : {}) };
}

export interface LentKey { env: Record<string, string>; revoke(): void }
export function lendModel(c: Connection, runtime: string): LentKey {
  if (!proxiable(c)) throw new KeyStaysOut(m().subscriptionOffPlace);
  upstreamOf(c, runtime);
  const token = randomBytes(TOKEN_BYTES).toString('hex');
  lent.set(token, { connectionId: c.id, runtime });
  return { env: proxiedEnv(c, runtime, token), revoke: () => { lent.delete(token); } };
}

function realAuth(c: Connection, runtime: string): Record<string, string> {
  const secret = c.secret ? open(c.secret) : NO_KEY;
  if (runtime === 'claude-code' && c.auth === 'api_key') return { 'x-api-key': secret };
  return { authorization: `Bearer ${secret}` };
}

export async function modelProxy(c: Context): Promise<Response> {
  const token = c.req.param('token') ?? '';
  const loan = lent.get(token);
  const connection = loan && getConnection(loan.connectionId);
  if (!loan || !connection) return c.json({ error: m().modelProxyRefused }, HTTP.unauthorized);
  const url = new URL(c.req.url);
  const path = url.pathname.slice(`${MODEL_PROXY_PATH}/${token}`.length);
  if (!MODEL_PATHS.has(path)) return c.json({ error: m().modelProxyPath(path) }, HTTP.forbidden);
  const headers = new Headers(c.req.raw.headers);
  for (const name of DROPPED) headers.delete(name);
  for (const [name, value] of Object.entries(realAuth(connection, loan.runtime))) headers.set(name, value);
  const body = c.req.method === 'GET' || c.req.method === 'HEAD' ? null : await c.req.arrayBuffer();
  const answer = await fetch(`${upstreamOf(connection, loan.runtime)}${path}${url.search}`, { method: c.req.method, headers, body });
  const back = new Headers(answer.headers);
  for (const name of DECODED) back.delete(name);
  return new Response(answer.body, { status: answer.status, headers: back });
}

import { localKey, say, serverUrl } from './env.js';
import { Expected, Transport, type Unreached } from './output.js';

const LOCAL_HEADER = 'x-duckdock-local';
export const TIMEOUT_MS = 10_000;

export const headers = (): Record<string, string> => { const key = localKey(); return key ? { [LOCAL_HEADER]: key } : {}; };

const TIMED_OUT = 'TimeoutError';
const REFUSED = 'ConnectionRefused';
const errorField = (e: unknown, field: 'name' | 'code') => (e && typeof e === 'object' ? String(Reflect.get(e, field) ?? '') : '');

function unreached(e: unknown, timeout: number): Unreached {
  if (errorField(e, 'name') === TIMED_OUT) return { kind: 'timeout', waitedMs: timeout };
  if (errorField(e, 'code') === REFUSED) return { kind: 'refused' };
  return { kind: 'other', reason: e instanceof Error ? e.message : String(e) };
}

export async function reach(url: string, init: RequestInit, timeout?: number): Promise<Response | Unreached> {
  return fetch(url, timeout === undefined ? init : { ...init, signal: AbortSignal.timeout(timeout) }).catch((e: unknown) => unreached(e, timeout ?? 0));
}

async function send(path: string, method: string, body: unknown, timeout: number): Promise<Response | Unreached> {
  return reach(`${serverUrl()}${path}`, {
    method,
    headers: { ...headers(), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }, timeout);
}

export const answers = async (timeout = TIMEOUT_MS) => { const res = await send('/healthz', 'GET', undefined, timeout); return res instanceof Response && res.ok; };

export async function api<T>(path: string, method = 'GET', body?: unknown, timeout = TIMEOUT_MS): Promise<T> {
  const res = await send(`/api${path}`, method, body, timeout);
  if (!(res instanceof Response)) throw new Transport(serverUrl(), res, res.kind === 'timeout' ? [say('server status'), say('logs')] : [say('server status'), say('server start')]);
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = data && typeof data === 'object' && 'error' in data ? String(data.error) : `HTTP ${res.status}`;
    throw new Expected(error, [], 'server_refusal');
  }
  return data as T;
}

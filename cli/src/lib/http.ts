import { localKey, say, serverUrl } from './env.js';
import { Expected, Transport } from './output.js';

const LOCAL_HEADER = 'x-duckdock-local';
const TIMEOUT_MS = 10_000;

export const headers = (): Record<string, string> => { const key = localKey(); return key ? { [LOCAL_HEADER]: key } : {}; };

async function send(path: string, method: string, body: unknown, timeout: number): Promise<Response | null> {
  return fetch(`${serverUrl()}${path}`, {
    method, signal: AbortSignal.timeout(timeout),
    headers: { ...headers(), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => null);
}

export const answers = async (timeout = TIMEOUT_MS) => (await send('/healthz', 'GET', undefined, timeout))?.ok === true;

export async function api<T>(path: string, method = 'GET', body?: unknown, timeout = TIMEOUT_MS): Promise<T> {
  const res = await send(`/api${path}`, method, body, timeout);
  if (!res) throw new Transport(serverUrl(), [say('server status'), say('server start')]);
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = data && typeof data === 'object' && 'error' in data ? String(data.error) : `HTTP ${res.status}`;
    throw new Expected(error, [], 'server_refusal');
  }
  return data as T;
}

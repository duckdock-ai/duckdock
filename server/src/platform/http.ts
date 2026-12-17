import { redacted } from './redact.js';
import type { Context, Next } from 'hono';
import { z } from 'zod';
import { CHANGE_HEADER, CHANGE_SUMMARY_HEADER } from './changeNote.shared.js';
import { CommandError, notingChange, run, type Actor, type ChangeNote, type Command } from './command.js';

export interface Env { Variables: { actor: Actor } }
export type Ctx = Context<Env>;

export const HTTP = { ok: 200, accepted: 202, notModified: 304, invalid: 400, unauthorized: 401, forbidden: 403, notFound: 404, methodNotAllowed: 405, conflict: 409, tooLarge: 413, tooMany: 429, failed: 500, upstream: 502 } as const;
const STATUS = { invalid: HTTP.invalid, not_found: HTTP.notFound, forbidden: HTTP.forbidden, conflict: HTTP.conflict } as const;
export const DEFAULT_PORT = 4400;
export const DEFAULT_WEB_PORT = 4401;
export const LOOPBACK = '127.0.0.1';
export const askedPort = (): number => Number(process.env.DUCKDOCK_PORT ?? DEFAULT_PORT);
let listening: number | null = null;
export const listensOn = (port: number): void => { listening = port; };
export const serverPort = (): number => listening ?? askedPort();
export const webPort = (): number => Number(process.env.DUCKDOCK_WEB_PORT ?? DEFAULT_WEB_PORT);
export const ownPorts = (): number[] => [...new Set([serverPort(), webPort(), DEFAULT_PORT, DEFAULT_WEB_PORT])];
export const localUrl = (path = ''): string => `http://${LOOPBACK}:${serverPort()}${path}`;
export const refusal = (c: Ctx, e: CommandError) => c.json({ error: redacted(e.message) }, STATUS[e.code]);

const Fields = z.record(z.string(), z.unknown());
export async function body(c: Ctx): Promise<Record<string, unknown>> {
  const fields = Fields.safeParse(await c.req.json().catch(() => ({})));
  return fields.success ? fields.data : {};
}

export async function noteChange(c: Context, next: Next): Promise<void> {
  if (c.req.method === 'GET') return next();
  const note: ChangeNote = { id: null, summary: '' };
  await notingChange(note, next);
  if (note.id === null) return;
  c.res.headers.set(CHANGE_HEADER, String(note.id));
  c.res.headers.set(CHANGE_SUMMARY_HEADER, encodeURIComponent(note.summary));
}

export async function command<I, O>(c: Ctx, cmd: Command<I, O>, input: unknown) {
  try { const out = await run(cmd, input, c.get('actor')); return c.json(out ?? { ok: true }); }
  catch (e) { if (e instanceof CommandError) return refusal(c, e); throw e; }
}

export const OPERATOR_MCP_PATH = '/mcp/operator';
export const connectWith = (url: string, key: string) => `claude mcp add --transport http duckdock ${url} --header "Authorization: Bearer ${key}"`;

const SHOWN_IN_PLACE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'text/plain']);
const STORED_CONTENT_POLICY = "sandbox; default-src 'none'; style-src 'unsafe-inline'";
const OWN_FRAMES_POLICY = "frame-ancestors 'self'";
const essenceOf = (type: string) => (type.split(';')[0] ?? '').trim().toLowerCase();
export function storedContent(type: string, name: string, cache: string): Record<string, string> {
  const shown = SHOWN_IN_PLACE.has(essenceOf(type)) ? 'inline' : 'attachment';
  return { 'content-type': type, 'content-disposition': `${shown}; filename*=UTF-8''${encodeURIComponent(name)}`, 'content-security-policy': STORED_CONTENT_POLICY, 'cache-control': cache };
}
export async function ownFramesOnly(c: Context, next: Next): Promise<void> {
  await next();
  c.res.headers.set('x-content-type-options', 'nosniff');
  c.res.headers.set('x-frame-options', 'SAMEORIGIN');
  c.res.headers.append('content-security-policy', OWN_FRAMES_POLICY);
}

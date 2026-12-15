import { redacted } from './redact.js';
import type { Context } from 'hono';
import { z } from 'zod';
import { CommandError, run, type Actor, type Command } from './command.js';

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

export async function command<I, O>(c: Ctx, cmd: Command<I, O>, input: unknown) {
  try { const out = await run(cmd, input, c.get('actor')); return c.json(out ?? { ok: true }); }
  catch (e) { if (e instanceof CommandError) return refusal(c, e); throw e; }
}

export const OPERATOR_MCP_PATH = '/mcp/operator';
export const connectWith = (url: string, key: string) => `claude mcp add --transport http duckdock ${url} --header "Authorization: Bearer ${key}"`;

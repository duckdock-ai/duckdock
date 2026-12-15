import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { run, type Actor } from '../platform/command.js';
import { HTTP, type Ctx, type Env } from '../platform/http.js';
import { m } from '../platform/i18n.js';
import { MAX_HEADER_CHARS, MAX_WEBHOOK_BODY_BYTES, WEBHOOK_PATH, webhookDeliver, type Delivered } from '../tasks/webhooks.js';
import { DELIVERY_HEADER, GITHUB_DELIVERY_HEADER, GITHUB_EVENT_HEADER, GITHUB_SIGNATURE_HEADER, SIGNATURE_HEADER, TIMESTAMP_HEADER } from '../tasks/webhookSignature.js';

const READ = [SIGNATURE_HEADER, TIMESTAMP_HEADER, DELIVERY_HEADER, GITHUB_SIGNATURE_HEADER, GITHUB_DELIVERY_HEADER, GITHUB_EVENT_HEADER];
const SENDER: Actor = { kind: 'external', name: 'webhook' };
const STATUS = { missing: HTTP.notFound, unsigned: HTTP.unauthorized, bad_signature: HTTP.unauthorized, stale: HTTP.unauthorized, replayed: HTTP.conflict, too_large: HTTP.tooLarge, not_json: HTTP.invalid } as const;

const headersOf = (c: Ctx): Record<string, string> => Object.fromEntries(READ.flatMap((name) => { const value = c.req.header(name); return value === undefined ? [] : [[name, value.slice(0, MAX_HEADER_CHARS)]]; }));

function answer(c: Ctx, out: Delivered) {
  return out.ok ? c.json({ ok: true }, HTTP.accepted) : c.json({ error: m().webhookRefused[out.why] }, STATUS[out.why]);
}

export function webhookRoutes(app: Hono<Env>): void {
  const path = `${WEBHOOK_PATH}:id`;
  const tooLarge = (c: Ctx) => answer(c, run(webhookDeliver, { id: c.req.param('id') ?? '', body: '', size: MAX_WEBHOOK_BODY_BYTES + 1, headers: {} }, SENDER));
  app.post(path, bodyLimit({ maxSize: MAX_WEBHOOK_BODY_BYTES, onError: tooLarge }), async (c) => {
    const body = await c.req.text();
    return answer(c, run(webhookDeliver, { id: c.req.param('id'), body, size: Buffer.byteLength(body), headers: headersOf(c) }, SENDER));
  });
}

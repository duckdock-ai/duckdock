import { randomUUID } from 'node:crypto';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import { apiModels, talkTo, targetOf, type Target } from '../chat/apiTalk.js';
import { apiError, completionChunk, completionWhole, DONE_LINE, modelEntry, type Completion } from '../chat/completions.js';
import { actorByToken } from '../people/apiTokens.js';
import { CommandError, type Actor } from '../platform/command.js';
import { HTTP, type Ctx, type Env } from '../platform/http.js';
import { m } from '../platform/i18n.js';
import { redacted } from '../platform/redact.js';

const MAX_MODEL_CHARS = 300;
const MAX_REQUEST_BYTES = 4_194_304;
const MAX_MESSAGES = 500;
const MAX_TEXT_CHARS = 200_000;
const MS_PER_S = 1000;
const BEARER = /^Bearer\s+/i;
const STATUS = { invalid: HTTP.invalid, not_found: HTTP.notFound, forbidden: HTTP.forbidden, conflict: HTTP.conflict } as const;
const TYPE = { invalid: 'invalid_request_error', not_found: 'invalid_request_error', forbidden: 'permission_error', conflict: 'conflict' } as const;

const Part = z.object({ type: z.string(), text: z.string().max(MAX_TEXT_CHARS).optional() });
const Message = z.object({ role: z.string(), content: z.union([z.string().max(MAX_TEXT_CHARS), z.array(Part), z.null()]).optional() });
const Request = z.object({
  model: z.string().min(1).max(MAX_MODEL_CHARS),
  messages: z.array(Message).min(1).max(MAX_MESSAGES),
  stream: z.boolean().optional(),
  tools: z.array(z.unknown()).optional(),
  functions: z.array(z.unknown()).optional(),
});
type Asked = z.infer<typeof Request>;

const textOf = (content: z.infer<typeof Message>['content']): string => (typeof content === 'string' ? content : (content ?? []).flatMap((part) => (part.type === 'text' && part.text ? [part.text] : [])).join('\n'));
const lastAsked = (asked: Asked): string => textOf(asked.messages.findLast((message) => message.role === 'user')?.content).trim();
const now = () => Math.floor(Date.now() / MS_PER_S);

function refused(c: Ctx, e: unknown) {
  if (e instanceof CommandError) return c.json(apiError(redacted(e.message), TYPE[e.code], e.code), STATUS[e.code]);
  return c.json(apiError(redacted(e instanceof Error ? e.message : String(e)), 'api_error', 'upstream'), HTTP.upstream);
}

function caller(c: Ctx): Actor | null {
  return actorByToken((c.req.header('authorization') ?? '').replace(BEARER, '').trim());
}

function asking(asked: Asked): { target: Target; text: string } {
  if (asked.tools?.length || asked.functions?.length) throw new CommandError('invalid', m().apiToolsRefused);
  const text = lastAsked(asked);
  if (!text) throw new CommandError('invalid', m().apiNoText);
  return { target: targetOf(asked.model), text };
}

function streamed(c: Ctx, call: Completion, target: Target, text: string, actor: Actor) {
  return streamSSE(c, async (stream) => {
    const abort = new AbortController();
    stream.onAbort(() => abort.abort());
    const send = (body: object) => { void stream.writeSSE({ data: JSON.stringify(body) }); };
    send(completionChunk(call, { role: 'assistant', content: '' }, null));
    try {
      await talkTo(target, text, actor, { piece: (content) => send(completionChunk(call, { content }, null)), signal: abort.signal });
      send(completionChunk(call, {}, 'stop'));
    } catch (e) {
      send(apiError(redacted(e instanceof Error ? e.message : String(e)), 'api_error', e instanceof CommandError ? e.code : 'upstream'));
    }
    await stream.writeSSE({ data: DONE_LINE });
  });
}

async function completions(c: Ctx) {
  const actor = caller(c);
  if (!actor) return c.json(apiError(m().apiTokenNeeded, 'invalid_request_error', 'invalid_api_key'), HTTP.unauthorized);
  const parsed = Request.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json(apiError(parsed.error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; '), 'invalid_request_error', 'invalid'), HTTP.invalid);
  try {
    const { target, text } = asking(parsed.data);
    const call = { id: `chatcmpl-${randomUUID()}`, model: parsed.data.model, created: now() };
    if (parsed.data.stream) return streamed(c, call, target, text, actor);
    const answer = await talkTo(target, text, actor, { piece: () => undefined, signal: c.req.raw.signal });
    return c.json(completionWhole(call, answer));
  } catch (e) { return refused(c, e); }
}

export function openaiRoutes(app: Hono<Env>): void {
  app.get('/v1/models', (c) => {
    if (!caller(c)) return c.json(apiError(m().apiTokenNeeded, 'invalid_request_error', 'invalid_api_key'), HTTP.unauthorized);
    const created = now();
    return c.json({ object: 'list', data: apiModels().map((id) => modelEntry(id, created)) });
  });
  app.post('/v1/chat/completions', bodyLimit({ maxSize: MAX_REQUEST_BYTES, onError: (c) => c.json(apiError(m().apiTooLarge, 'invalid_request_error', 'too_large'), HTTP.tooLarge, { connection: 'close' }) }), completions);
}

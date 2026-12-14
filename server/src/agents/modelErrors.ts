import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { m } from '../platform/i18n.js';
import { ModelError, ModelLimited, type ModelErrorKind } from './adapters/duckdock/transcript.js';

export const DETAIL_CHARS = 300;
const MS_IN_SECOND = 1000;
const CODE_DEPTH = 3;
const HTTP = { timeout: 408, conflict: 409, payment: 402, unauthorized: 401, forbidden: 403, notFound: 404, tooLarge: 413, tooMany: 429, server: 500, unavailable: 503, overloaded: 529 } as const;
const CLIENT_ERRORS = { from: 400, to: 499 } as const;

const OVERFLOW_TEXT = [
  /prompt is too long/i,
  /input is too long for (?:the )?(?:requested|selected) model/i,
  /exceeds the context window/i,
  /exceeds (?:the )?(?:model'?s )?maximum context length/i,
  /input token count.*exceeds the maximum/i,
  /maximum prompt length is \d+/i,
  /reduce the length of the messages/i,
  /maximum context length is \d+ tokens/i,
  /input(?: \(\d+ tokens\))? is longer than the model'?s context length/i,
  /exceeds the available context size/i,
  /greater than the context length/i,
  /context window (?:exceeds limit|exceeded)/i,
  /context[_ ]length[_ ]exceeded/i,
  /input length.*exceeds.*context length/i,
  /prompt (?:too long|exceeds max length)/i,
  /model_context_window_exceeded/i,
  /token limit exceeded/i,
  /too many tokens/i,
];
const NOT_OVERFLOW_TEXT = [/rate limit/i, /too many requests/i, /max[_ ]tokens must be less than/i, /too many tokens(?: per day)?, please wait/i];
const OVERFLOW_CODES = new Set(['context_length_exceeded', 'model_context_window_exceeded']);
const TOO_LARGE_TEXT = /request entity too large|payload too large|request too large|image.{0,40}(?:too large|exceeds|dimensions)/i;
const THINKING_BINDING_TEXT = /bound to a different conversation|invalid `?signature`? in `?thinking`? block/i;
const QUOTA_CODES = new Set(['insufficient_quota', 'usage_not_included', 'billing_error', 'credit_limit_exceeded', 'creditlimitexceeded']);
const QUOTA_TEXT = /insufficient[-_\s]?(?:quota|balance|funds)|(?<!token_)quota[-_\s]?exceeded|credit balance|budget exceeded|billing/i;
const AUTH_CODES = new Set(['authentication_error', 'permission_error', 'permission_denied', 'invalid_api_key', 'api_key_invalid']);
const AUTH_TEXT = /incorrect api key provided|invalid (?:x-)?api.?key/i;
const RATE_TEXT = /rate[-_\s]?limit|too[_\s]?many[_\s]?requests/i;
const MODEL_CODES = new Set(['model_not_found', 'not_found_error']);
const OVERLOAD_CODES = new Set(['overloaded_error', 'server_is_overloaded']);
const SERVER_CODES = new Set(['api_error', 'internal_error', 'server_error', 'service_unavailable', 'timeout_error']);
const SERVER_TEXT = /overloaded|temporarily unavailable|service[-_\s]?unavailable|(?:server|internal)[-_\s]?error|try again/i;
const NETWORK_CODES = new Set(['ECONNRESET', 'ECONNREFUSED', 'ECONNABORTED', 'ETIMEDOUT', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'ENETDOWN', 'UND_ERR_SOCKET', 'ConnectionRefused', 'ConnectionClosed']);
const NETWORK_TEXT = /socket connection was closed|socket hang up|other side closed|network connection was lost|fetch failed|terminated/i;

interface Failure { status: number | undefined; codes: string[]; text: string; body: unknown; headers: Headers | null }

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function codesOf(body: unknown, depth = 0): string[] {
  if (!isRecord(body) || depth > CODE_DEPTH) return [];
  const own = ['type', 'code'].flatMap((key) => { const value = body[key]; return typeof value === 'string' && value !== 'error' ? [value.toLowerCase()] : []; });
  return [...own, ...Object.values(body).flatMap((value) => codesOf(value, depth + 1))];
}

function providerText(body: unknown, fallback: string): string {
  const inner = isRecord(body) && isRecord(body.error) ? body.error : body;
  const said = isRecord(inner) && typeof inner.message === 'string' ? inner.message : fallback;
  return said.replace(/\s+/g, ' ').trim().slice(0, DETAIL_CHARS);
}

export function retryAfterMs(headers: Headers | null, now = Date.now()): number | null {
  const millis = Number(headers?.get('retry-after-ms') ?? '');
  if (headers?.get('retry-after-ms') && Number.isFinite(millis)) return Math.max(0, Math.ceil(millis));
  const value = headers?.get('retry-after');
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, Math.ceil(seconds * MS_IN_SECOND));
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}

const clientScoped = (status: number | undefined) => status === undefined || (status >= CLIENT_ERRORS.from && status <= CLIENT_ERRORS.to);
const has = (codes: string[], set: Set<string>) => codes.some((code) => set.has(code));

function overflowed({ status, codes, text }: Failure): boolean {
  if (!clientScoped(status) || status === HTTP.tooMany) return false;
  if (has(codes, OVERFLOW_CODES)) return true;
  return !NOT_OVERFLOW_TEXT.some((p) => p.test(text)) && OVERFLOW_TEXT.some((p) => p.test(text));
}

function accountKind({ status, codes, text }: Failure): ModelErrorKind | null {
  if (status === HTTP.payment || has(codes, QUOTA_CODES) || ((status === HTTP.tooMany || clientScoped(status)) && QUOTA_TEXT.test(text))) return 'billing';
  if (status === HTTP.unauthorized || status === HTTP.forbidden || has(codes, AUTH_CODES) || AUTH_TEXT.test(text)) return 'auth';
  if (status === HTTP.tooMany || codes.some((code) => code.includes('rate_limit')) || RATE_TEXT.test(text)) return 'rate_limit';
  return null;
}

function serverKind({ status, codes, text }: Failure): ModelErrorKind | null {
  if (status === HTTP.overloaded || status === HTTP.unavailable || has(codes, OVERLOAD_CODES)) return 'overloaded';
  if (status === HTTP.timeout || status === HTTP.conflict || (status !== undefined && status >= HTTP.server)) return 'server';
  if (status === undefined && (has(codes, SERVER_CODES) || SERVER_TEXT.test(text))) return 'server';
  return null;
}

export function kindOf(failure: Failure): ModelErrorKind {
  if (overflowed(failure)) return 'context_overflow';
  if (failure.status === HTTP.tooLarge || codesOf(failure.body).includes('request_too_large') || TOO_LARGE_TEXT.test(failure.text)) return 'too_large';
  const account = accountKind(failure);
  if (account) return account;
  if (failure.status === HTTP.notFound || has(failure.codes, MODEL_CODES)) return 'model_not_found';
  const server = serverKind(failure);
  if (server) return server;
  if (clientScoped(failure.status) && THINKING_BINDING_TEXT.test(failure.text)) return 'thinking_binding';
  return failure.status === undefined ? 'unknown' : 'invalid';
}

const isApiError = (error: unknown): error is InstanceType<typeof Anthropic.APIError> | InstanceType<typeof OpenAI.APIError> => error instanceof Anthropic.APIError || error instanceof OpenAI.APIError;
const isAbort = (error: unknown) => error instanceof Anthropic.APIUserAbortError || error instanceof OpenAI.APIUserAbortError;
const isTimeout = (error: unknown) => error instanceof Anthropic.APIConnectionTimeoutError || error instanceof OpenAI.APIConnectionTimeoutError;
const isConnection = (error: unknown) => error instanceof Anthropic.APIConnectionError || error instanceof OpenAI.APIConnectionError;

function codeOf(error: unknown, depth = 0): string | null {
  if (!(error instanceof Error) || depth > CODE_DEPTH) return null;
  const code = 'code' in error && typeof error.code === 'string' ? error.code : null;
  return code && NETWORK_CODES.has(code) ? code : codeOf(error.cause, depth + 1);
}

function failed(kind: ModelErrorKind, detail: string, retryAfter: number | null = null): ModelError {
  const message = m().modelFailed(m().modelErrors[kind], detail);
  return kind === 'rate_limit' ? new ModelLimited(message, retryAfter === null ? null : Date.now() + retryAfter) : new ModelError(message, kind, retryAfter);
}

function detailOf(failure: Failure, said: string): string {
  const code = failure.codes.find((c) => c !== 'invalid_request_error') ?? failure.codes[0] ?? '';
  const head = [failure.status ?? '', code].filter(Boolean).join(' ');
  return head ? `${head}: ${said}` : said;
}

export function modelErrorOf(error: unknown): ModelError | null {
  if (error instanceof ModelError) return error;
  if (!(error instanceof Error) || isAbort(error)) return null;
  if (isTimeout(error)) return failed('timeout', error.message.slice(0, DETAIL_CHARS));
  const network = codeOf(error);
  if (network || (isConnection(error) && !isApiErrorWithBody(error)) || NETWORK_TEXT.test(error.message)) return failed('network', network ?? error.message.slice(0, DETAIL_CHARS));
  if (!isApiError(error)) return null;
  const headers = error.headers instanceof Headers ? error.headers : null;
  const failure: Failure = { status: error.status, codes: codesOf(error.error), text: error.message, body: error.error, headers };
  return failed(kindOf(failure), detailOf(failure, providerText(error.error, error.message)), retryAfterMs(headers));
}

function isApiErrorWithBody(error: Error): boolean {
  return isApiError(error) && codesOf(error.error).length > 0;
}

export async function* classifiedTurn<T>(turn: () => AsyncGenerator<T>): AsyncGenerator<T> {
  try { yield* turn(); }
  catch (error) { throw modelErrorOf(error) ?? error; }
}

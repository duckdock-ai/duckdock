import { expect, test } from 'bun:test';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { anthropicApi } from '../src/agents/anthropicApi.js';
import { anthropicTurn } from '../src/agents/anthropicTurn.js';
import { openaiTurn } from '../src/agents/openaiTurn.js';
import { RETRY_TIMING, retryDelay, steadyTurn, type RetryTiming } from '../src/agents/modelRetry.js';
import { ModelError, ModelLimited, type TurnEvent } from '../src/agents/adapters/duckdock/transcript.js';
import { anthropicAnswer, anthropicError, anthropicStreamError, drained, fakeModel, inTurn, json, stalled, turnRequest, type Reply } from './kit/model.js';

const OUTPUT = 1000;
const QUICK_MS = 5;
const IDLE_MS = 200;
const LONG_RESET_S = 3600;
const SHORT_RESET_S = 0;
const QUICK: RetryTiming = { ...RETRY_TIMING, baseMs: QUICK_MS, maxMs: QUICK_MS, idleMs: IDLE_MS };

function anthropicTurns(replies: Reply[], timing = QUICK, signal = new AbortController().signal) {
  const model = fakeModel(replies);
  const client = new Anthropic({ baseURL: model.url, apiKey: 'key', maxRetries: 0 });
  const events = steadyTurn(turnRequest(undefined, signal), (attempt, quiet) => anthropicTurn(client, attempt, OUTPUT, quiet), timing);
  return { model, events };
}

const answerText = (events: TurnEvent[]) => events.flatMap((ev) => (ev.kind === 'answer' ? ev.answer.message.parts : [])).flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('');

test('an overloaded model, a server error and a dropped stream are tried again until the answer comes', async () => {
  const { model, events } = anthropicTurns([anthropicError(529, 'overloaded_error', 'Overloaded'), anthropicError(500, 'api_error', 'Internal'), anthropicStreamError('overloaded_error'), anthropicAnswer('done')]);
  expect(answerText(await drained(events))).toBe('done');
  expect(model.seen.length).toBe(4);
  model.stop();
});

test('a rate limit with a short reset waits and tries again; a long reset ends the turn as limited at once', async () => {
  const short = anthropicTurns([anthropicError(429, 'rate_limit_error', 'slow down', { 'retry-after': String(SHORT_RESET_S) }), anthropicAnswer('ok')]);
  expect(answerText(await drained(short.events))).toBe('ok');
  short.model.stop();
  const long = anthropicTurns([anthropicError(429, 'rate_limit_error', 'slow down', { 'retry-after': String(LONG_RESET_S) }), anthropicAnswer('never')]);
  expect(await drained(long.events).then(() => null, (e: unknown) => e)).toBeInstanceOf(ModelLimited);
  expect(long.model.seen.length).toBe(1);
  long.model.stop();
});

test('a failure that a new attempt cannot change is not tried again', async () => {
  const { model, events } = anthropicTurns([anthropicError(401, 'authentication_error', 'invalid x-api-key'), anthropicAnswer('never')]);
  const error = await drained(events).then(() => null, (e: unknown) => e);
  expect(error instanceof ModelError ? error.kind : null).toBe('auth');
  expect(model.seen.length).toBe(1);
  model.stop();
});

test('retries stop after the limit and the last failure reaches the run', async () => {
  const limit = 2;
  const { model, events } = anthropicTurns(Array.from({ length: limit + 2 }, () => anthropicError(503, 'api_error', 'unavailable')), { ...QUICK, retries: limit });
  const error = await drained(events).then(() => null, (e: unknown) => e);
  expect(error instanceof ModelError ? error.kind : null).toBe('overloaded');
  expect(model.seen.length).toBe(limit + 1);
  model.stop();
});

test('a stream that goes silent is cut after the idle time and tried again', async () => {
  const { model, events } = anthropicTurns([stalled(), anthropicAnswer('after silence')]);
  expect(answerText(await drained(events))).toBe('after silence');
  model.stop();
});

test('stopping the run while it waits for a retry ends it without another attempt', async () => {
  const stop = new AbortController();
  const waiting = { ...QUICK, baseMs: RETRY_TIMING.maxMs, maxMs: RETRY_TIMING.maxMs, random: () => { stop.abort(); return 0; } };
  const { model, events } = anthropicTurns([anthropicError(529, 'overloaded_error', 'Overloaded'), anthropicAnswer('never')], waiting, stop.signal);
  const error = await drained(events).then(() => null, (e: unknown) => e);
  expect(error instanceof ModelError ? error.kind : null).toBe('overloaded');
  expect(model.seen.length).toBe(1);
  model.stop();
});

test('the OpenAI port retries a server error the same way', async () => {
  const boom = json(500, { error: { message: 'boom', type: 'server_error' } });
  const model = fakeModel([boom, boom]);
  const client = new OpenAI({ baseURL: model.url, apiKey: 'key', maxRetries: 0 });
  const twice = { ...QUICK, retries: 1 };
  const error = await drained(steadyTurn(turnRequest(), (attempt, quiet) => openaiTurn(client, attempt, OUTPUT, quiet), twice)).then(() => null, (e: unknown) => e);
  expect(error instanceof ModelError ? error.kind : null).toBe('server');
  expect(model.seen.length).toBe(2);
  model.stop();
});

test('the backoff grows, stays under its cap and never comes before the provider asked', () => {
  const half = () => 0.5;
  expect(retryDelay(1, null, { ...RETRY_TIMING, random: half })).toBe(RETRY_TIMING.baseMs);
  expect(retryDelay(3, null, { ...RETRY_TIMING, random: half })).toBe(RETRY_TIMING.baseMs * 4);
  expect(retryDelay(20, null, { ...RETRY_TIMING, random: () => 1 })).toBe(RETRY_TIMING.maxMs);
  expect(retryDelay(1, RETRY_TIMING.maxMs * 2, RETRY_TIMING)).toBe(RETRY_TIMING.maxMs * 2);
});

test('the DuckDock port itself tries an overloaded model again', async () => {
  const model = fakeModel([], inTurn([anthropicError(529, 'overloaded_error', 'Overloaded'), anthropicAnswer('second time')]));
  const events = await drained(anthropicApi.port({ auth: 'endpoint', base_url: model.url, secret: '' }).turn(turnRequest(), OUTPUT));
  expect(answerText(events)).toBe('second time');
  model.stop();
}, RETRY_TIMING.baseMs * 3);

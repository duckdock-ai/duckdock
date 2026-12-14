import { afterAll, beforeAll, expect, test } from 'bun:test';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { anthropicTurn } from '../src/agents/anthropicTurn.js';
import { RETRY_TIMING, steadyTurn } from '../src/agents/modelRetry.js';
import { modelErrorOf } from '../src/agents/modelErrors.js';
import { failureOf } from '../src/agents/providers.shared.js';
import { errorFailure, runFailure } from '../src/agents/connections.js';
import { runLoop } from '../src/agents/adapters/duckdock/loop.js';
import { memoryStore } from '../src/agents/adapters/duckdock/sessionStore.js';
import type { AgentEvent } from '../src/agents/adapters/types.js';
import { tmpdir } from 'node:os';
import { isOverflow } from '../src/agents/adapters/duckdock/compaction.js';
import { ModelError, ModelLimited, type ModelErrorKind, type ModelPort } from '../src/agents/adapters/duckdock/transcript.js';
import { getLanguage, setLanguage, type Language } from '../src/platform/i18n.js';
import { anthropicError, anthropicStreamError, drained, fakeModel, turnRequest, type Reply } from './fakeModel.js';

const OUTPUT = 1000;
const HOUR_S = 3600;
const MS = 1000;
const before = getLanguage();
beforeAll(() => setLanguage('en'));
afterAll(() => setLanguage(before));

const ONCE = { ...RETRY_TIMING, retries: 0 };
const turnAt = (url: string) => {
  const client = new Anthropic({ baseURL: url, apiKey: 'key', maxRetries: 0 });
  return steadyTurn(turnRequest(), (attempt, quiet) => anthropicTurn(client, attempt, OUTPUT, quiet), ONCE);
};

async function failureFrom(reply: Reply): Promise<unknown> {
  const model = fakeModel([reply]);
  try {
    await drained(turnAt(model.url));
    return null;
  } catch (error) {
    return error;
  } finally {
    model.stop();
  }
}

const cases: [string, Reply, ModelErrorKind][] = [
  ['a refused key', anthropicError(401, 'authentication_error', 'invalid x-api-key'), 'auth'],
  ['a low balance', anthropicError(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.'), 'billing'],
  ['a long prompt', anthropicError(400, 'invalid_request_error', 'prompt is too long: 250000 tokens > 200000 maximum'), 'context_overflow'],
  ['a large request', anthropicError(413, 'request_too_large', 'Request exceeds the maximum allowed number of bytes.'), 'too_large'],
  ['an unknown model', anthropicError(404, 'not_found_error', 'model: claude-nope'), 'model_not_found'],
  ['an overloaded model', anthropicError(529, 'overloaded_error', 'Overloaded'), 'overloaded'],
  ['an overload inside the stream', anthropicStreamError('overloaded_error'), 'overloaded'],
  ['a bad request', anthropicError(400, 'invalid_request_error', 'tools.0.name: String should match pattern'), 'invalid'],
];

for (const [what, reply, kind] of cases) {
  test(`the DuckDock runtime names ${what} as ${kind}`, async () => {
    const error = await failureFrom(reply);
    expect(error).toBeInstanceOf(ModelError);
    if (error instanceof ModelError) expect(error.kind).toBe(kind);
  });
}

test('a rate limit with a long reset becomes a limit with its end, not a plain failure', async () => {
  const error = await failureFrom(anthropicError(429, 'rate_limit_error', 'Number of request tokens has exceeded your per-minute rate limit', { 'retry-after': String(HOUR_S) }));
  expect(error).toBeInstanceOf(ModelLimited);
  if (error instanceof ModelLimited) expect(error.until ?? 0).toBeGreaterThan(Date.now() + (HOUR_S - 1) * MS);
});

test('a provider that cannot be reached is a network failure', async () => {
  const model = fakeModel([]);
  model.stop();
  const error = await drained(turnAt(model.url)).then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(ModelError);
  if (error instanceof ModelError) expect(error.kind).toBe('network');
});

test('an OpenAI context error is an overflow the compaction recognises in every language', () => {
  const sdk = OpenAI.APIError.generate(400, { error: { message: 'Your input exceeds the context window of this model.', type: 'invalid_request_error', code: 'context_length_exceeded' } }, undefined, new Headers());
  for (const language of ['ru', 'en'] satisfies Language[]) {
    setLanguage(language);
    const error = modelErrorOf(sdk);
    expect(error?.kind).toBe('context_overflow');
    expect(isOverflow(error)).toBe(true);
  }
  setLanguage('en');
});

test('the feed text of an account failure still marks the connection the same way in both languages', async () => {
  const expected: [Reply, string][] = [
    [anthropicError(401, 'authentication_error', 'invalid x-api-key'), 'rejected'],
    [anthropicError(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.'), 'billing'],
    [anthropicError(429, 'rate_limit_error', 'rate limited'), 'rate_limit'],
  ];
  for (const language of ['ru', 'en'] satisfies Language[]) {
    setLanguage(language);
    for (const [reply, failure] of expected) {
      const error = await failureFrom(reply);
      expect(error instanceof Error ? failureOf(error.message) : '').toBe(failure);
    }
  }
  setLanguage('en');
});

test('a finished run and a failed check are judged by the kind of the model failure, and an overload that outlasted retries is no limit', async () => {
  const overload = await failureFrom(anthropicError(529, 'overloaded_error', 'Overloaded'));
  const limited = await failureFrom(anthropicError(429, 'rate_limit_error', 'rate limited'));
  const refused = await failureFrom(anthropicError(401, 'authentication_error', 'invalid x-api-key'));
  const ended = async (error: unknown) => {
    const port: ModelPort = { limits: async () => ({ window: null, output: OUTPUT }), turn: () => { throw error; } };
    let last: AgentEvent | undefined;
    for await (const ev of runLoop({ port, model: 'm', system: 's', tools: [], prompt: [{ type: 'text', text: 'go' }], maxTurns: 1, signal: new AbortController().signal, guard: () => ({ allow: true }), store: memoryStore(), scratch: tmpdir(), sessionId: null, fork: false, taskId: null })) last = ev;
    return last?.type === 'finished' ? last : { type: 'finished' as const, ok: true };
  };
  expect(runFailure(await ended(overload))).toBe('unknown');
  expect(runFailure(await ended(limited))).toBe('rate_limit');
  expect(runFailure(await ended(refused))).toBe('rejected');
  expect(errorFailure(overload)).toBe('unknown');
  expect(errorFailure(limited)).toBe('rate_limit');
  expect(runFailure({ type: 'finished', ok: false, error: 'API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}' })).toBe('unknown');
  expect(runFailure({ type: 'finished', ok: false, error: 'API Error: 429 rate limit reached' })).toBe('rate_limit');
});

import { m } from '../platform/i18n.js';
import { ModelError, type ModelErrorKind, type TurnEvent, type TurnRequest } from './adapters/duckdock/transcript.js';
import { classifiedTurn } from './modelErrors.js';

export const MAX_MODEL_RETRIES = 5;
export const RETRY_BASE_DELAY_MS = 2_000;
export const RETRY_MAX_DELAY_MS = 30_000;
export const LONG_RESET_MS = 60_000;
export const STREAM_IDLE_TIMEOUT_MS = 300_000;
const JITTER_FLOOR = 0.5;
const MS_IN_SECOND = 1000;
const RETRIED: ReadonlySet<ModelErrorKind> = new Set(['rate_limit', 'overloaded', 'server', 'network', 'timeout', 'unknown']);

export interface RetryTiming { retries: number; baseMs: number; maxMs: number; longResetMs: number; idleMs: number; random: () => number }
export const RETRY_TIMING: RetryTiming = { retries: MAX_MODEL_RETRIES, baseMs: RETRY_BASE_DELAY_MS, maxMs: RETRY_MAX_DELAY_MS, longResetMs: LONG_RESET_MS, idleMs: STREAM_IDLE_TIMEOUT_MS, random: Math.random };

export type Quiet = <T>(events: AsyncIterable<T>) => AsyncIterable<T>;
export const unguarded: Quiet = (events) => events;

export function retryDelay(retry: number, retryAfterMs: number | null, timing: RetryTiming): number {
  const exponential = Math.min(timing.maxMs, timing.baseMs * 2 ** Math.max(0, retry - 1));
  const jittered = Math.min(timing.maxMs, Math.round(exponential * (JITTER_FLOOR + timing.random())));
  return Math.max(jittered, retryAfterMs ?? 0);
}

const silence = (idleMs: number) => new ModelError(m().modelFailed(m().modelErrors.timeout, m().modelSilent(Math.round(idleMs / MS_IN_SECOND))), 'timeout');

async function* quietly<T>(events: AsyncIterable<T>, idleMs: number, abort: AbortController): AsyncGenerator<T> {
  const iterator = events[Symbol.asyncIterator]();
  for (;;) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const silent = new Promise<never>((_, reject) => { timer = setTimeout(() => { reject(silence(idleMs)); abort.abort(); }, idleMs); });
    const next = await Promise.race([iterator.next(), silent]).finally(() => clearTimeout(timer));
    if (next.done) return;
    yield next.value;
  }
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

const retried = (error: unknown, timing: RetryTiming): error is ModelError => error instanceof ModelError && RETRIED.has(error.kind) && !(error.kind === 'rate_limit' && (error.retryAfterMs ?? 0) > timing.longResetMs);

export type Attempt = (request: TurnRequest, quiet: Quiet) => AsyncGenerator<TurnEvent>;

export async function* steadyTurn(request: TurnRequest, attempt: Attempt, timing: RetryTiming = RETRY_TIMING): AsyncGenerator<TurnEvent> {
  for (let retry = 1; ; retry += 1) {
    const abort = new AbortController();
    const signal = AbortSignal.any([request.signal, abort.signal]);
    let thinking = false;
    let answered = false;
    try {
      for await (const ev of classifiedTurn(() => attempt({ ...request, signal }, (events) => quietly(events, timing.idleMs, abort)))) {
        if (ev.kind === 'thinking') thinking = ev.on;
        if (ev.kind === 'answer') answered = true;
        yield ev;
      }
      return;
    } catch (error) {
      if (request.signal.aborted || answered || retry > timing.retries || !retried(error, timing)) throw error;
      if (thinking) yield { kind: 'thinking', on: false };
      const delayMs = retryDelay(retry, error.retryAfterMs, timing);
      yield { kind: 'retry', attempt: retry, max: timing.retries, delayMs, error: error.message };
      await pause(delayMs, request.signal);
      if (request.signal.aborted) throw error;
    }
  }
}

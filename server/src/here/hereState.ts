import { getAsk, openAsksOfSession, type Ask } from '../db.js';
import { announce } from '../platform/bus.js';
import { readJson } from '../platform/stored.js';
import { z } from 'zod';
import { optionsOf, parkAsk, patternsOf } from '../flows/asks.js';
import { reasonOf } from '../flows/askReason.js';
import type { HereAsk, HereLive } from './here.shared.js';

export type Settled = 'answered' | 'parked';
interface Running { abort: AbortController; live: HereLive; cut: 'stop' | 'now' | null }

const running = new Map<string, Running>();
const queues = new Map<string, string[]>();
const waiting = new Map<string, { session: string; settle: (settled: Settled) => void }>();

const NOTHING_LIVE: HereLive = { tool: '', pulse: null, context: null };
const inputShape = z.record(z.string(), z.unknown());

export const turnOf = (id: string): Running | undefined => running.get(id);
export const isBusy = (id: string): boolean => running.has(id);
export const liveOf = (id: string): HereLive => running.get(id)?.live ?? NOTHING_LIVE;

export function beginTurn(id: string): AbortController {
  const abort = new AbortController();
  running.set(id, { abort, live: NOTHING_LIVE, cut: null });
  announce({ type: 'here_busy', session_id: id, busy: true });
  return abort;
}
export function endTurn(id: string): void {
  running.delete(id);
  parkAll(id);
  announce({ type: 'here_busy', session_id: id, busy: false });
}
export function showLive(id: string, live: Partial<HereLive>): void {
  const turn = running.get(id);
  if (!turn) return;
  turn.live = { ...turn.live, ...live };
  announce({ type: 'here_live', session_id: id, ...turn.live });
}
export function cutTurn(id: string, why: 'stop' | 'now'): boolean {
  const turn = running.get(id);
  if (!turn) return false;
  turn.cut = why;
  parkAll(id);
  turn.abort.abort();
  return true;
}

export const queueOf = (id: string): string[] => queues.get(id) ?? [];
function setQueue(id: string, queued: string[]) {
  if (queued.length) queues.set(id, queued); else queues.delete(id);
  announce({ type: 'here_queue', session_id: id, queued });
}
export const enqueue = (id: string, text: string, first: boolean): void => setQueue(id, first ? [text, ...queueOf(id)] : [...queueOf(id), text]);
export function takeNext(id: string): string | null {
  const [next, ...rest] = queueOf(id);
  if (next === undefined) return null;
  setQueue(id, rest);
  return next;
}
export function returnQueue(id: string): string[] {
  const texts = queueOf(id);
  setQueue(id, []);
  if (texts.length) announce({ type: 'here_returned', session_id: id, texts });
  return texts;
}

export const hereAskOf = (ask: Ask): HereAsk => ({
  id: ask.id, project_id: ask.project_id, kind: ask.kind, tool: ask.tool, subject: ask.subject, input: readJson(ask.input, inputShape, {}), options: optionsOf(ask), patterns: patternsOf(ask), risk: ask.risk,
  reason: reasonOf(ask),
});
export const askOf = (id: string): HereAsk | null => { const first = openAsksOfSession(id)[0]; return first ? hereAskOf(first) : null; };
export const showAsk = (id: string): void => announce({ type: 'here_ask', session_id: id, ask: askOf(id) });

export function waitForAnswer(sessionId: string, askId: string, signal: AbortSignal): Promise<Settled> {
  if (signal.aborted) return Promise.resolve('parked');
  showAsk(sessionId);
  return new Promise<Settled>((resolve) => { waiting.set(askId, { session: sessionId, settle: resolve }); });
}
export function settleWaiting(askId: string): boolean {
  const waiter = waiting.get(askId);
  if (!waiter) return false;
  waiting.delete(askId);
  showAsk(waiter.session);
  waiter.settle(getAsk(askId)?.status === 'answered' ? 'answered' : 'parked');
  return true;
}
function parkAll(id: string): void {
  for (const [askId, waiter] of waiting) {
    if (waiter.session !== id) continue;
    waiting.delete(askId);
    const ask = getAsk(askId);
    if (ask) parkAsk(ask);
    waiter.settle('parked');
  }
}

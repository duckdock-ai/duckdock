import { randomUUID } from 'node:crypto';
import { announce } from '../platform/bus.js';
import type { HereMode } from '../db.js';
import type { Grants } from './approval.js';
import type { HereAnswer, HereAsk, HereAskKind, HereLive } from './here.shared.js';

export interface Answered { answer: HereAnswer; note: string }
interface Waiting { ask: HereAsk; settle: (answered: Answered) => void }
interface Running { abort: AbortController; live: HereLive; cut: 'stop' | 'now' | null }

const running = new Map<string, Running>();
const queues = new Map<string, string[]>();
const asks = new Map<string, Waiting[]>();
const grants = new Map<string, Grants>();
const hostsOnce = new Map<string, Set<string>>();

const NOTHING_LIVE: HereLive = { tool: '', pulse: null, context: null };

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
  refuseAll(id);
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
  refuseAll(id);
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

export const askOf = (id: string): HereAsk | null => asks.get(id)?.[0]?.ask ?? null;
export function waitForAnswer(id: string, kind: HereAskKind, call: { tool: string; subject: string; input: Record<string, unknown> }, signal: AbortSignal): Promise<Answered> {
  if (signal.aborted) return Promise.resolve({ answer: 'deny', note: '' });
  const ask: HereAsk = { id: randomUUID(), kind, ...call };
  return new Promise<Answered>((resolve) => {
    const line = [...(asks.get(id) ?? []), { ask, settle: resolve }];
    asks.set(id, line);
    if (line.length === 1) announce({ type: 'here_ask', session_id: id, ask });
  });
}
export function settleAsk(id: string, answered: Answered, askId: string): boolean {
  const [first, ...rest] = asks.get(id) ?? [];
  if (!first || first.ask.id !== askId) return false;
  if (rest.length) asks.set(id, rest); else asks.delete(id);
  announce({ type: 'here_ask', session_id: id, ask: rest[0]?.ask ?? null });
  first.settle(answered);
  return true;
}
function refuseAll(id: string): void {
  const waiting = asks.get(id) ?? [];
  asks.delete(id);
  if (waiting.length) announce({ type: 'here_ask', session_id: id, ask: null });
  for (const one of waiting) one.settle({ answer: 'deny', note: '' });
}

export const grantsOf = (id: string, mode: HereMode): Grants => ({ programs: grants.get(id)?.programs ?? [], mode });
export const keepGrants = (id: string, kept: Grants): void => { grants.set(id, kept); };
export const hostAllowedOnce = (id: string, host: string): boolean => hostsOnce.get(id)?.has(host) === true;
export const allowHostOnce = (id: string, host: string): void => { hostsOnce.set(id, (hostsOnce.get(id) ?? new Set()).add(host)); };

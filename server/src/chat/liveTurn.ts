import type { Drafted } from '../agents/adapters/types.js';
import type { Pulse } from '../agents/pulse.shared.js';
import { announce } from '../platform/bus.js';
import { redacted } from '../platform/redact.js';
import { DUCKDOCK_TOOL } from '../platform/toolServer.js';
import type { Lane } from './chatQuestions.js';
import { NO_LIVE, withDeltas, withoutSettled, type DraftDelta, type DraftKind, type LiveTurn, type TurnStatus } from './turnParts.shared.js';

const DRAFT_INTERVAL_MS = 80;
const TRAILING_WORD = /\S+$/;
const shownOf = (text: string) => redacted(text.replace(TRAILING_WORD, ''));
const lives = new Map<string, LiveTurn>();
export const liveTurnOf = (conversationId: string): LiveTurn => lives.get(conversationId) ?? NO_LIVE;

export function liveDraft({ projectId, conversationId }: Lane) {
  let live: LiveTurn = { ...NO_LIVE, pulse: { started: Date.now(), tokens: 0, input: 0, thinking: null, thought: 0 } };
  let message = 0;
  const written = new Map<string, { kind: DraftKind; full: string; shown: string }>();
  let changed = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sent = 0;
  let said = '';
  const kinds = new Map<number, DraftKind>();
  const deltaOf = (key: string): DraftDelta[] => {
    const part = written.get(key);
    if (!part) return [];
    const next = shownOf(part.full);
    const was = part.shown;
    part.shown = next;
    if (next === was) return [];
    return next.startsWith(was) ? [{ key, kind: part.kind, delta: next.slice(was.length) }] : [{ key, kind: part.kind, delta: next, replace: true }];
  };
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    sent = Date.now();
    const parts = [...changed].flatMap(deltaOf);
    changed = new Set();
    live = { ...live, parts: withDeltas(live.parts, parts) };
    lives.set(conversationId, live);
    announce({ type: 'chat_draft', project_id: projectId, conversation_id: conversationId, tool: live.tool, pulse: live.pulse, status: live.status, parts });
  };
  const soon = () => { timer ??= setTimeout(flush, Math.max(0, DRAFT_INTERVAL_MS - (Date.now() - sent))); };
  const delta = (index: number, kind: DraftKind, text: string) => {
    const key = `${message}:${index}`;
    const part = written.get(key) ?? { kind, full: '', shown: '' };
    part.full += text;
    written.set(key, part);
    changed.add(key);
    soon();
  };
  const started = (ev: Extract<Drafted, { kind: 'block' }>) => {
    if (ev.block === 'tool') { live = { ...live, tool: (ev.name ?? '').replace(DUCKDOCK_TOOL, '') }; flush(); }
    else kinds.set(ev.index, ev.block);
  };
  flush();
  return {
    drafted(ev: Drafted) {
      if (ev.kind === 'retry') { live = { ...live, status: { kind: 'retry', attempt: ev.attempt, max: ev.max, delay_ms: ev.delayMs, error: ev.error, at: Date.now() } }; flush(); return; }
      if (ev.kind === 'status') { const status: TurnStatus = ev.compacting ? { kind: 'compacting', since: Date.now() } : null; live = { ...live, status }; flush(); return; }
      if (live.status?.kind === 'retry') live = { ...live, status: null };
      if (ev.kind === 'message') message += 1;
      else if (ev.kind === 'block') started(ev);
      else if (kinds.get(ev.index) === 'thinking') delta(ev.index, 'thinking', ev.text);
      else { said += ev.text; live = { ...live, tool: '' }; delta(ev.index, 'text', ev.text); }
    },
    pulsed(pulse: Pulse) { live = { ...live, pulse }; flush(); },
    settle(kind: DraftKind) {
      if (changed.size) flush();
      const first = live.parts.find((part) => part.kind === kind);
      if (first) written.delete(first.key);
      live = { ...live, parts: withoutSettled(live.parts, kind) };
      lives.set(conversationId, live);
      if (kind === 'text') said = '';
    },
    toolEnded() { if (live.tool) { live = { ...live, tool: '' }; flush(); } },
    said: () => said,
    end() { clearTimeout(timer); timer = undefined; lives.delete(conversationId); },
  };
}
export type LiveDraft = ReturnType<typeof liveDraft>;

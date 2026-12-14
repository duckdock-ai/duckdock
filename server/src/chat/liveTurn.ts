import type { SDKAPIRetryMessage, SDKPartialAssistantMessage, SDKStatusMessage } from '@anthropic-ai/claude-agent-sdk';
import { pulseMeter } from '../agents/pulse.js';
import { announce } from '../platform/bus.js';
import { redacted } from '../platform/redact.js';
import { DUCKDOCK_TOOL } from '../platform/toolServer.js';
import { NO_LIVE, withDeltas, withoutSettled, type DraftDelta, type DraftKind, type LiveTurn, type TurnStatus } from './turnParts.shared.js';

const DRAFT_INTERVAL_MS = 80;
const TRAILING_WORD = /\S+$/;
const shownOf = (text: string) => redacted(text.replace(TRAILING_WORD, ''));
const lives = new Map<string, LiveTurn>();
export const liveTurnOf = (projectId: string): LiveTurn => lives.get(projectId) ?? NO_LIVE;

type StreamEvent = SDKPartialAssistantMessage['event'];

export function liveDraft(projectId: string) {
  const meter = pulseMeter();
  let live: LiveTurn = { ...NO_LIVE, pulse: meter.pulse() };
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
    live = { ...live, parts: withDeltas(live.parts, parts), pulse: meter.pulse() };
    lives.set(projectId, live);
    announce({ type: 'chat_draft', project_id: projectId, tool: live.tool, pulse: live.pulse, status: live.status, parts });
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
  const started = (ev: Extract<StreamEvent, { type: 'content_block_start' }>) => {
    const block = ev.content_block;
    if (block.type === 'tool_use') { live = { ...live, tool: block.name.replace(DUCKDOCK_TOOL, '') }; flush(); }
    else if (block.type === 'text' || block.type === 'thinking') kinds.set(ev.index, block.type);
  };
  flush();
  return {
    stream(ev: StreamEvent) {
      const beat = meter.take(ev);
      if (live.status?.kind === 'retry') live = { ...live, status: null };
      if (ev.type === 'message_start') message += 1;
      if (ev.type === 'content_block_start') started(ev);
      else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') { said += ev.delta.text; live = { ...live, tool: '' }; delta(ev.index, 'text', ev.delta.text); }
      else if (ev.type === 'content_block_delta' && ev.delta.type === 'thinking_delta') delta(ev.index, kinds.get(ev.index) ?? 'thinking', ev.delta.thinking);
      else if (beat) flush();
    },
    retrying(msg: SDKAPIRetryMessage) { live = { ...live, status: { kind: 'retry', attempt: msg.attempt, max: msg.max_retries, delay_ms: msg.retry_delay_ms, error: msg.error, at: Date.now() } }; flush(); },
    statused(msg: SDKStatusMessage) {
      const status: TurnStatus = msg.status === 'compacting' ? { kind: 'compacting', since: Date.now() } : null;
      live = { ...live, status };
      flush();
    },
    settle(kind: DraftKind) {
      if (changed.size) flush();
      const first = live.parts.find((part) => part.kind === kind);
      if (first) written.delete(first.key);
      live = { ...live, parts: withoutSettled(live.parts, kind) };
      lives.set(projectId, live);
      if (kind === 'text') said = '';
    },
    toolEnded() { if (live.tool) { live = { ...live, tool: '' }; flush(); } },
    said: () => said,
    end() { clearTimeout(timer); timer = undefined; lives.delete(projectId); },
  };
}
export type LiveDraft = ReturnType<typeof liveDraft>;

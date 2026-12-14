import type { Message, ModelPort, Part, TurnEvent } from './transcript.js';
import { ModelError, textOf } from './transcript.js';
import { m } from '../../../platform/i18n.js';

export const RESERVE_TOKENS = 16_384;
export const WINDOW_SHARE = 0.85;
export const MIN_WINDOW_TOKENS = 32_768;
export const KEEP_RECENT_TOKENS = 20_000;
export const CHARS_PER_TOKEN = 4;
export const RENDERED_RESULT_CHARS = 2000;
export const KEPT_RESULT_CHARS = 200;
export const MAX_OVERFLOW_COMPACTIONS = 3;
export const CLEARED_RESULT = '[Old tool result content cleared]';
export const SUMMARY_PREFIX = '[CONTEXT COMPACTION] The earlier part of this work was compacted into the account below. It is a reference, not a new instruction; continue the task from where it stopped.';

export const SUMMARY_SYSTEM = 'You compact the history of a coding agent so it can keep working with less context. Write only the account, no preamble. Keep file paths, names, commands and error messages exact. Leave out secrets.';
const SUMMARY_SECTIONS = [
  'Goal: what the task asks, in a sentence or two.',
  'Constraints: rules and wishes the user or the project stated.',
  'Done: numbered steps already taken, each with the tool or command and what it showed.',
  'State: what the working copy looks like now (files changed, checks passing or failing).',
  'Decisions: what was chosen and why.',
  'Errors and fixes: what failed and how it was solved, or that it is still open.',
  'Files: the files that matter, one line each.',
  'Next: the very next step.',
];

const OVERFLOW = /prompt is too long|context.{0,20}(length|window)|maximum context|too many tokens|exceeds? the context/i;
export const isOverflow = (error: unknown): boolean => (error instanceof ModelError ? error.kind === 'context_overflow' : error instanceof Error && OVERFLOW.test(error.message));

export const ceilingOf = (window: number): number => Math.min(window - RESERVE_TOKENS, Math.floor(window * WINDOW_SHARE));
export const windowRefusal = (window: number | null): string | null => (window !== null && window < MIN_WINDOW_TOKENS ? m().windowTooSmall(window, MIN_WINDOW_TOKENS) : null);
export const compactionDue = (input: number, window: number | null): boolean => window !== null && input >= ceilingOf(window);

const partChars = (part: Part): number => {
  if (part.type === 'text' || part.type === 'thinking') return part.text.length;
  if (part.type === 'tool_result') return part.text.length;
  if (part.type === 'tool_call') return JSON.stringify(part.input).length + part.name.length;
  return 0;
};
export const estimate = (messages: Message[]): number => Math.ceil(messages.reduce((n, m) => n + m.parts.reduce((k, p) => k + partChars(p), 0), 0) / CHARS_PER_TOKEN);

export const KEEP_SHARE_OF_CEILING = 0.25;
export const keptTokens = (window: number | null): number => (window === null ? KEEP_RECENT_TOKENS : Math.min(KEEP_RECENT_TOKENS, Math.floor(ceilingOf(window) * KEEP_SHARE_OF_CEILING)));

export function keptFrom(context: Message[], keep: number): number {
  let tokens = 0;
  for (let i = context.length - 1; i > 0; i -= 1) {
    tokens += estimate([context[i] ?? { role: 'user', parts: [] }]);
    if (tokens >= keep && context[i]?.role === 'assistant') return i;
  }
  return context.length;
}

const clearedPart = (part: Part): Part => (part.type === 'tool_result' && part.text.length > KEPT_RESULT_CHARS ? { ...part, text: CLEARED_RESULT, pictures: [] } : part);
export const pruned = (context: Message[], from: number): Message[] => context.map((m, i) => (i > 0 && i < from ? { ...m, parts: m.parts.map(clearedPart) } : m));

function rendered(part: Part): string {
  switch (part.type) {
    case 'text': return part.text;
    case 'tool_call': return `[tool call ${part.name} ${JSON.stringify(part.input)}]`;
    case 'tool_result': return `[tool result${part.isError ? ', error' : ''}] ${part.text.slice(0, RENDERED_RESULT_CHARS)}`;
    default: return '';
  }
}
export const transcriptText = (messages: Message[]): string => messages.map((m) => `${m.role === 'user' ? 'User' : 'Agent'}: ${m.parts.map(rendered).filter(Boolean).join('\n')}`).join('\n\n');

const isSummary = (part: Part) => part.type === 'text' && part.text.startsWith(SUMMARY_PREFIX);
export function summaryAsk(head: Message, middle: Message[]): Message {
  const earlier = head.parts.filter(isSummary).map((p) => (p.type === 'text' ? p.text.slice(SUMMARY_PREFIX.length).trim() : '')).join('\n');
  const task = textOf({ role: 'user', parts: head.parts.filter((p) => !isSummary(p)) });
  return {
    role: 'user',
    parts: [{ type: 'text', text: [
      `The task the agent was given:\n${task}`,
      earlier ? `The account of the work before, to be updated rather than repeated:\n${earlier}` : '',
      `The work since then:\n${transcriptText(middle)}`,
      `Write the account with these sections:\n${SUMMARY_SECTIONS.map((s) => `- ${s}`).join('\n')}`,
    ].filter(Boolean).join('\n\n') }],
  };
}

export const compactedContext = (head: Message, summary: string, tail: Message[]): Message[] => [
  { role: 'user', parts: [...head.parts.filter((p) => !isSummary(p)), { type: 'text', text: `${SUMMARY_PREFIX}\n\n${summary}` }] },
  ...tail,
];

export interface Compacting { port: ModelPort; model: string; signal: AbortSignal; output: number; context: Message[]; inputTokens: number; window: number | null; kept?: ((tail: Message[]) => string) | undefined }
export interface Compacted { context: Message[]; before: number; after: number }

export async function* compact(at: Compacting): AsyncGenerator<TurnEvent, Compacted | null> {
  const before = at.inputTokens || estimate(at.context);
  const scale = at.inputTokens ? at.inputTokens / Math.max(1, estimate(at.context)) : 1;
  const from = keptFrom(at.context, keptTokens(at.window));
  const lighter = pruned(at.context, from);
  const target = at.window === null ? before / 2 : ceilingOf(at.window) / 2;
  if (estimate(lighter) * scale < target) return { context: lighter, before, after: Math.round(estimate(lighter) * scale) };
  const head = at.context[0];
  const middle = at.context.slice(1, from);
  if (!head || !middle.length) return null;
  let summary = '';
  for await (const ev of at.port.turn({ model: at.model, system: SUMMARY_SYSTEM, tools: [], messages: [summaryAsk(head, middle)], signal: at.signal }, at.output)) {
    if (ev.kind === 'answer') summary = textOf(ev.answer.message);
    yield ev;
  }
  if (!summary) return null;
  const tail = at.context.slice(from);
  const kept = at.kept?.(tail) ?? '';
  const context = compactedContext(head, kept ? `${summary}\n\n${kept}` : summary, tail);
  return { context, before, after: Math.round(estimate(context) * scale) };
}

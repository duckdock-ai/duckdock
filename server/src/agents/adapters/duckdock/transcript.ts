import type { ModelProperties } from '../../modelProperties.shared.js';
import type { Effort } from '../../../platform/effort.shared.js';

export interface Picture { type: string; data: string }

export type Part =
  | { type: 'text'; text: string }
  | { type: 'image'; picture: Picture }
  | { type: 'thinking'; text: string; signature: string }
  | { type: 'reasoning'; id: string; encrypted: string }
  | { type: 'tool_call'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; id: string; text: string; isError: boolean; pictures: Picture[] };

export interface Message { role: 'user' | 'assistant'; parts: Part[] }

export interface Usage { input: number; output: number; cacheRead: number; cacheWrite: number; cacheWriteHour?: number }
export const NO_USAGE: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
export const addUsage = (a: Usage, b: Usage): Usage => ({ input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite, cacheWriteHour: (a.cacheWriteHour ?? 0) + (b.cacheWriteHour ?? 0) });

export interface JsonObjectSchema { type: 'object'; properties: Record<string, unknown>; required?: string[] }
export interface ToolDecl { name: string; description: string; inputSchema: JsonObjectSchema }

export const STOPS = ['done', 'tools', 'length', 'refusal'] as const;
export type Stop = (typeof STOPS)[number];

export interface LostThought { type: string; reason: string; key: string }
export interface Answer { message: Message; stop: Stop; refusal: string; usage: Usage; lost?: LostThought[] }

export type TurnEvent =
  | { kind: 'output'; tokens: number }
  | { kind: 'thinking'; on: boolean }
  | { kind: 'text'; text: string; thinking: boolean }
  | { kind: 'retry'; attempt: number; max: number; delayMs: number; error: string }
  | { kind: 'answer'; answer: Answer };

export const CACHE_TTLS = ['5m', '1h'] as const;
export type CacheTtl = (typeof CACHE_TTLS)[number];
export const PERSON_WAIT_CACHE_TTL: CacheTtl = '1h';

export interface TurnRequest {
  model: string;
  system: string;
  tools: ToolDecl[];
  messages: Message[];
  effort?: Effort | undefined;
  signal: AbortSignal;
  sessionId?: string | null | undefined;
  cacheTtl?: CacheTtl | undefined;
  dropMismatchedThinking?: boolean | undefined;
}

export interface ModelLimits { window: number | null; output: number }

export interface ModelPort {
  limits(model: string): Promise<ModelLimits>;
  turn(request: TurnRequest, output: number): AsyncIterable<TurnEvent>;
  grow?(model: string): Promise<ModelLimits | null>;
  properties?(model: string): Promise<ModelProperties>;
}

export const textOf = (message: Message): string => message.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n').trim();
export const callsOf = (message: Message) => message.parts.flatMap((p) => (p.type === 'tool_call' ? [p] : []));

export const MODEL_ERRORS = ['auth', 'billing', 'rate_limit', 'overloaded', 'server', 'context_overflow', 'too_large', 'model_not_found', 'network', 'timeout', 'thinking_binding', 'invalid', 'unknown'] as const;
export type ModelErrorKind = (typeof MODEL_ERRORS)[number];

export class ModelError extends Error {
  constructor(message: string, readonly kind: ModelErrorKind, readonly retryAfterMs: number | null = null) { super(message); }
}

export class ModelLimited extends ModelError {
  constructor(message: string, readonly until: number | null) { super(message, 'rate_limit', until === null ? null : Math.max(0, until - Date.now())); }
}

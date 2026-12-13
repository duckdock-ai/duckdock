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

export interface Usage { input: number; output: number; cacheRead: number; cacheWrite: number }
export const NO_USAGE: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
export const addUsage = (a: Usage, b: Usage): Usage => ({ input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite });

export interface JsonObjectSchema { type: 'object'; properties: Record<string, unknown>; required?: string[] }
export interface ToolDecl { name: string; description: string; inputSchema: JsonObjectSchema }

export const STOPS = ['done', 'tools', 'length', 'refusal'] as const;
export type Stop = (typeof STOPS)[number];

export interface Answer { message: Message; stop: Stop; refusal: string; usage: Usage }

export type TurnEvent =
  | { kind: 'output'; tokens: number }
  | { kind: 'thinking'; on: boolean }
  | { kind: 'answer'; answer: Answer };

export interface TurnRequest {
  model: string;
  system: string;
  tools: ToolDecl[];
  messages: Message[];
  effort?: Effort | undefined;
  signal: AbortSignal;
}

export interface ModelLimits { window: number | null; output: number }

export interface ModelPort {
  limits(model: string): Promise<ModelLimits>;
  turn(request: TurnRequest, output: number): AsyncIterable<TurnEvent>;
}

export const textOf = (message: Message): string => message.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n').trim();
export const callsOf = (message: Message) => message.parts.flatMap((p) => (p.type === 'tool_call' ? [p] : []));

const RATE_LIMITED = 429;
const MS_IN_SECOND = 1000;
export class ModelLimited extends Error {
  constructor(message: string, readonly until: number | null) { super(message); }
}
function retryAfter(error: Error): number | null {
  const headers = 'headers' in error && error.headers instanceof Headers ? error.headers : null;
  const seconds = Number(headers?.get('retry-after') ?? '');
  return seconds > 0 ? Date.now() + seconds * MS_IN_SECOND : null;
}
export function limitedOr(error: unknown): unknown {
  if (!(error instanceof Error) || !('status' in error) || error.status !== RATE_LIMITED) return error;
  return new ModelLimited(error.message, retryAfter(error));
}

export async function* limitedTurn(turn: () => AsyncGenerator<TurnEvent>): AsyncGenerator<TurnEvent> {
  try { yield* turn(); }
  catch (error) { throw limitedOr(error); }
}

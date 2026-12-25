import type { Pulse } from '../agents/pulse.shared.js';

export type DraftKind = 'text' | 'thinking';
export interface DraftDelta { key: string; kind: DraftKind; delta: string; replace?: boolean }
export interface DraftPart { key: string; kind: DraftKind; text: string }
export type TurnStatus =
  | { kind: 'retry'; attempt: number; max: number; delay_ms: number; error: string; at: number }
  | { kind: 'compacting'; since: number }
  | null;
export interface LiveTurn { parts: DraftPart[]; tool: string; pulse: Pulse | null; status: TurnStatus }
export const NO_LIVE: LiveTurn = { parts: [], tool: '', pulse: null, status: null };

export function withDeltas(parts: DraftPart[], deltas: DraftDelta[]): DraftPart[] {
  let next = parts;
  for (const { key, kind, delta, replace } of deltas) {
    const at = next.findIndex((part) => part.key === key);
    const found = next[at];
    next = found ? next.map((part, i) => (i === at ? { ...found, text: replace ? delta : found.text + delta } : part)) : [...next, { key, kind, text: delta }];
  }
  return next;
}

export const withoutSettled = (parts: DraftPart[], kind: string): DraftPart[] => {
  const at = parts.findIndex((part) => part.kind === kind);
  return at < 0 ? parts : parts.filter((_, i) => i !== at);
};

export interface StepOutcome { ok: boolean; ms: number; output: string; cut: number; images: string[] }
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export function outcomeOf(text: string): StepOutcome | null {
  if (!text) return null;
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!isRecord(raw) || typeof raw.ok !== 'boolean' || typeof raw.ms !== 'number') return null;
  const images = Array.isArray(raw.images) ? raw.images.filter((one): one is string => typeof one === 'string') : [];
  return { ok: raw.ok, ms: raw.ms, output: typeof raw.output === 'string' ? raw.output : '', cut: typeof raw.cut === 'number' ? raw.cut : 0, images };
}

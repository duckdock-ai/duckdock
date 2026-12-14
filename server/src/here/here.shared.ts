import type { Pulse } from '../agents/pulse.shared.js';

export type HereAskKind = 'edit' | 'command' | 'host';
export type HereAnswer = 'once' | 'always' | 'project' | 'deny';
export const ASK_ANSWERS: Record<HereAskKind, HereAnswer[]> = { edit: ['once', 'always', 'deny'], command: ['once', 'always', 'deny'], host: ['once', 'project', 'deny'] };
export interface HereAsk { id: string; kind: HereAskKind; tool: string; subject: string; input: Record<string, unknown> }
export interface HereLineShown { id: number; ts: number; role: string; text: string; detail: string }
export interface HereStep { name: string; input: Record<string, unknown>; ok: boolean | null; output: string }
export interface HereLive { tool: string; pulse: Pulse | null; context: number | null }
export interface HereSessionShown {
  id: string; project_id: string; project: string; folder: string; agent: string; runtime: string; connection: string; model: string;
  mode: string; approvals: boolean; title: string; tokens: number;
}
export interface HereNow { session: HereSessionShown; lines: HereLineShown[]; busy: boolean; queued: string[]; ask: HereAsk | null; live: HereLive }

export const stepOf = (detail: string): HereStep | null => {
  let parsed: unknown;
  try { parsed = JSON.parse(detail); } catch { return null; }
  if (!parsed || typeof parsed !== 'object' || !('name' in parsed) || typeof parsed.name !== 'string') return null;
  const input = 'input' in parsed && parsed.input && typeof parsed.input === 'object' && !Array.isArray(parsed.input) ? parsed.input as Record<string, unknown> : {};
  const ok = 'ok' in parsed && typeof parsed.ok === 'boolean' ? parsed.ok : null;
  const output = 'output' in parsed && typeof parsed.output === 'string' ? parsed.output : '';
  return { name: parsed.name, input, ok, output };
};

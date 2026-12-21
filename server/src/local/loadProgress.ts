import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import type { LocalLoading } from './local.shared.js';

export const TEXT_STAGE_SHARE = 0.85;
export const STALE_LOAD_MS = 120_000;
const PERCENT = 100;
const TEXT_STAGE = 'text_model';
const LOAD_EVENTS = new Set(['status_change', 'model_status']);

const eventShape = z.object({ model: z.string(), event: z.string(), data: z.object({ status: z.string().optional(), progress: z.object({ stages: z.array(z.string()).optional(), current: z.string().optional(), value: z.number().optional() }).optional() }).optional() });

export type Loading = LocalLoading;

export function compositePercent(stages: string[], current: string, value: number): number {
  const clamp = (x: number) => Math.max(0, Math.min(PERCENT, Math.round(x * PERCENT)));
  if (stages.length < 2 || !stages.includes(current)) return clamp(value);
  const extras = stages.filter((stage) => stage !== TEXT_STAGE).length;
  const share = (stage: string) => (stage === TEXT_STAGE ? TEXT_STAGE_SHARE : (1 - TEXT_STAGE_SHARE) / extras);
  let offset = 0;
  for (const stage of stages) {
    if (stage === current) return clamp(offset + share(stage) * value);
    offset += share(stage);
  }
  return clamp(value);
}

type LoadEvent = z.infer<typeof eventShape>;

function loadingEvent(snapshot: Map<string, Loading>, event: LoadEvent, now: number): boolean {
  const progress = event.data?.progress;
  const known = progress?.current && progress.value !== undefined ? compositePercent(progress.stages ?? [], progress.current, progress.value) : null;
  const before = snapshot.get(event.model);
  const next = { stage: progress?.current ?? '', percent: known ?? before?.percent ?? null, at: now };
  snapshot.set(event.model, next);
  return before?.percent !== next.percent || before.stage !== next.stage;
}

export function applyEvent(snapshot: Map<string, Loading>, line: string, now: number): boolean {
  if (!line.startsWith('data:')) return false;
  const event = readJson(line.slice('data:'.length).trim(), eventShape);
  if (!event) return false;
  const statusEvent = LOAD_EVENTS.has(event.event);
  if (statusEvent && event.data?.status === 'loading') return loadingEvent(snapshot, event, now);
  if (!statusEvent && event.event !== 'model_remove') return false;
  snapshot.delete(event.model);
  return true;
}

export function freshLoads(snapshot: Map<string, Loading>, now: number): Record<string, Loading> {
  for (const [model, loading] of snapshot) if (now - loading.at > STALE_LOAD_MS) snapshot.delete(model);
  return Object.fromEntries(snapshot);
}

export interface LoadWatch { snapshot: Map<string, Loading>; changed: () => void }

export async function watchLoads(url: string, key: string, { snapshot, changed }: LoadWatch, signal: AbortSignal): Promise<void> {
  const answer = await fetch(url, { headers: { authorization: `Bearer ${key}`, accept: 'text/event-stream' }, signal });
  const reader = answer.body?.getReader();
  if (!answer.ok || !reader) return;
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) if (applyEvent(snapshot, line.trim(), Date.now())) changed();
  }
  snapshot.clear();
}

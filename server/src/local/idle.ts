import { z } from 'zod';

export const IDLE_UNLOAD_MS = 900_000;
export const SWEEP_EVERY_MS = 120_000;
const RESIDENT = new Set(['loaded', 'ready']);
const PROCESSING_METRIC = 'llamacpp:requests_processing';

export interface Router { models(): Promise<Record<string, string> | null>; slots(model: string): Promise<unknown>; metrics(model: string): Promise<string | null>; unload(model: string): Promise<boolean> }
export type Busy = 'idle' | 'busy' | 'unknown';

const slotsShape = z.array(z.object({ is_processing: z.boolean().optional() }));

export async function busyness(router: Router, model: string): Promise<Busy> {
  const slots = slotsShape.safeParse(await router.slots(model));
  const metrics = await router.metrics(model);
  if (!slots.success || metrics === null) return 'unknown';
  if (slots.data.some((slot) => slot.is_processing)) return 'busy';
  const processing = metrics.split('\n').find((line) => line.startsWith(PROCESSING_METRIC));
  return processing && Number(processing.trim().split(/\s+/).at(-1)) !== 0 ? 'busy' : 'idle';
}

export async function sweepIdle(router: Router, idleSince: Map<string, number>, now: number): Promise<string[]> {
  const statuses = await router.models();
  if (!statuses) return [];
  const unloaded: string[] = [];
  for (const [model, status] of Object.entries(statuses)) {
    if (!RESIDENT.has(status)) { idleSince.delete(model); continue; }
    const busy = await busyness(router, model);
    if (busy === 'unknown') continue;
    if (busy === 'busy') { idleSince.delete(model); continue; }
    const since = idleSince.get(model) ?? now;
    idleSince.set(model, since);
    if (now - since < IDLE_UNLOAD_MS) continue;
    if (await router.unload(model)) { idleSince.delete(model); unloaded.push(model); }
  }
  return unloaded;
}

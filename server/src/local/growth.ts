import { z } from 'zod';
import { machineFacts } from '../platform/machine.js';
import { LOCAL_CATALOG } from './catalog.js';
import { budgetOf, ladder } from './fit.js';
import { readDecisions, setWindowOverride } from './presets.js';
import { decodeTokS } from './recommend.js';
import { routerJson, serverView } from './server.js';

export const GROWTH_SPEED_FLOOR_TOK_S = 6;
const slotsShape = z.array(z.object({ is_processing: z.boolean().optional() }));

export async function nextWindow(model: string): Promise<number | null> {
  const decision = (await readDecisions()).find((one) => one.id === model && !one.refused);
  if (!decision) return null;
  const next = ladder(decision.native).find((rung) => rung > decision.window);
  if (!next) return null;
  const entry = LOCAL_CATALOG.find((one) => one.id === model);
  if (entry && decodeTokS(entry, budgetOf(await machineFacts()).budget, decision.spilled) < GROWTH_SPEED_FLOOR_TOK_S) return null;
  return next;
}

export async function engineIdle(model: string): Promise<boolean> {
  const slots = slotsShape.safeParse(await routerJson(`/slots?model=${encodeURIComponent(model)}&autoload=false`));
  return slots.success && !slots.data.some((slot) => slot.is_processing);
}

export function growLocal(refresh: () => Promise<unknown>) {
  return async (baseUrl: string, model: string): Promise<number | null> => {
    const view = serverView();
    if (view.status !== 'running' || view.base_url !== baseUrl.replace(/\/+$/, '')) return null;
    const next = await nextWindow(model);
    if (!next || !(await engineIdle(model))) return null;
    await setWindowOverride(model, next);
    await refresh();
    const granted = (await readDecisions()).find((one) => one.id === model)?.window ?? 0;
    if (granted >= next) return granted;
    await setWindowOverride(model, null);
    return null;
  };
}

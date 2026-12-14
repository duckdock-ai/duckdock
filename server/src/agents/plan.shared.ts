export const PLAN_EVENT = 'plan';
export const PLAN_STATES = ['pending', 'in_progress', 'completed'] as const;
export type PlanState = (typeof PLAN_STATES)[number];
export interface PlanItem { id: string; text: string; active: string; state: PlanState }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const stateOf = (value: unknown): PlanState | undefined => PLAN_STATES.find((state) => state === value);

function itemOf(value: unknown): PlanItem[] {
  if (!isRecord(value) || typeof value.text !== 'string') return [];
  const state = stateOf(value.state);
  if (!state) return [];
  return [{ id: typeof value.id === 'string' ? value.id : '', text: value.text, active: typeof value.active === 'string' ? value.active : '', state }];
}

export function planOf(text: string): PlanItem[] {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return []; }
  return isRecord(raw) && Array.isArray(raw.items) ? raw.items.flatMap(itemOf) : [];
}

export const planText = (items: PlanItem[]): string => JSON.stringify({ items });
export const planDone = (items: PlanItem[]): number => items.filter((item) => item.state === 'completed').length;
export const planNow = (items: PlanItem[]): PlanItem | undefined => items.find((item) => item.state === 'in_progress');

import { POINT_ACTS, POINT_KINDS, type PointAct, type PointKind } from '../platform/pointer.shared.js';

export interface ActionTouch { kind: PointKind; id: string; act: PointAct }
export interface LeadAction { command: string; title: string; touches: ActionTouch[] }

const isText = (x: unknown): x is string => typeof x === 'string';
const touchOf = (x: unknown): ActionTouch[] => {
  if (typeof x !== 'object' || x === null) return [];
  const { kind, id, act } = x as Record<string, unknown>;
  const k = POINT_KINDS.find((one) => one === kind);
  const a = POINT_ACTS.find((one) => one === act);
  return k && a && isText(id) ? [{ kind: k, id, act: a }] : [];
};

export function actionOf(text: string): LeadAction | undefined {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return undefined; }
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { command, title, touches } = raw as Record<string, unknown>;
  const shown = Array.isArray(touches) ? touches.flatMap(touchOf) : [];
  return isText(command) && shown.length ? { command, title: isText(title) ? title : '', touches: shown } : undefined;
}

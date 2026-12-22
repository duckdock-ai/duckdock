import { POINT_ACTS, POINT_KINDS, type PointAct, type PointKind } from '../platform/pointer.shared.js';
import { isText, parsedRecord, recordOf } from '../platform/narrow.shared.js';

export interface ActionItem { command: string; title: string; id: string; project?: string }
export interface LeadAction { kind: PointKind; act: PointAct; items: ActionItem[]; by: string }

const itemOf = (x: unknown): ActionItem[] => {
  const raw = recordOf(x);
  return raw && isText(raw.command) && isText(raw.title) && isText(raw.id) ? [{ command: raw.command, title: raw.title, id: raw.id, ...(isText(raw.project) && raw.project ? { project: raw.project } : {}) }] : [];
};

export function actionOf(text: string): LeadAction | undefined {
  const raw = parsedRecord(text);
  const kind = POINT_KINDS.find((one) => one === raw?.kind);
  const act = POINT_ACTS.find((one) => one === raw?.act);
  const items = Array.isArray(raw?.items) ? raw.items.flatMap(itemOf) : [];
  return kind && act && items.length ? { kind, act, items, by: isText(raw?.by) ? raw.by : '' } : undefined;
}

export const actionItemName = (kind: PointKind, item: ActionItem, settingNames: Record<string, string>): string => (kind === 'setting' ? settingNames[item.id] ?? item.title : item.title) || item.id;

export const SNOOZE_KINDS = ['task', 'pull', 'notice', 'page', 'ask'] as const;
export type SnoozeKind = (typeof SNOOZE_KINDS)[number];
export interface Snoozed { kind: SnoozeKind; item: string; until: number }
export interface SnoozedShown extends Snoozed { id: string; wait: string; title: string; project_id: string }
export const snoozeParts = (item: string): { id: string; wait: string } => { const at = item.lastIndexOf(':'); return at < 0 ? { id: item, wait: '' } : { id: item.slice(0, at), wait: item.slice(at + 1) }; };

export const snoozeItem = (id: string, wait = ''): string => (wait ? `${id}:${wait}` : id);
export const snoozedNow = (list: Snoozed[], kind: SnoozeKind, item: string, now: number): Snoozed | undefined => list.find((one) => one.kind === kind && one.item === item && one.until > now);
export const nextWake = (list: Snoozed[], now: number): number | null => list.reduce<number | null>((soonest, one) => (one.until > now && (soonest === null || one.until < soonest) ? one.until : soonest), null);

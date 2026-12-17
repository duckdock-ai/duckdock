import { and, eq, gt, lte } from 'drizzle-orm';
import { orm } from './connection.js';
import './core.js';
import { snoozes, type SnoozeRow } from './schema/index.js';

export type { SnoozeRow };
export interface SnoozeKey { person_id: string; kind: string; item: string }

const at = (key: SnoozeKey) => and(eq(snoozes.person_id, key.person_id), eq(snoozes.kind, key.kind), eq(snoozes.item, key.item));
export function putSnooze(key: SnoozeKey & { project_id: string; until: number }): SnoozeRow {
  const now = Date.now();
  orm.delete(snoozes).where(and(eq(snoozes.person_id, key.person_id), lte(snoozes.until, now))).run();
  return orm.insert(snoozes).values({ ...key, created: now }).onConflictDoUpdate({ target: [snoozes.person_id, snoozes.kind, snoozes.item], set: { until: key.until, project_id: key.project_id, created: now } }).returning().get();
}
export const dropSnooze = (key: SnoozeKey): boolean => orm.delete(snoozes).where(at(key)).returning().all().length > 0;
export const snoozesOf = (personId: string, now: number): SnoozeRow[] => orm.select().from(snoozes).where(and(eq(snoozes.person_id, personId), gt(snoozes.until, now))).all();

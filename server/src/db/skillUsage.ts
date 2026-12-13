import { eq, sql } from 'drizzle-orm';
import { orm } from './connection.js';
import './core.js';
import { skillUsage as usage, type SkillUsage } from './schema/index.js';

export type { SkillUsage } from './schema/index.js';
export function noteSkillLoaded(skill: string): void {
  const now = Date.now();
  orm.insert(usage).values({ skill, loaded: 1, last_loaded: now, changed: 0 }).onConflictDoUpdate({ target: usage.skill, set: { loaded: sql`${usage.loaded} + 1`, last_loaded: now } }).run();
}
export function noteSkillChanged(skill: string): void {
  const now = Date.now();
  orm.insert(usage).values({ skill, loaded: 0, changed: 1, last_changed: now }).onConflictDoUpdate({ target: usage.skill, set: { changed: sql`${usage.changed} + 1`, last_changed: now } }).run();
}
export const skillUsage = (): SkillUsage[] => orm.select().from(usage).all();
export function forgetSkillUsage(skill: string): void { orm.delete(usage).where(eq(usage.skill, skill)).run(); }

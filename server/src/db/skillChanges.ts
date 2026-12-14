import { and, countDistinct, desc, eq } from 'drizzle-orm';
import { orm } from './connection.js';
import './core.js';
import { skillChanges, type SkillChange } from './schema/index.js';

export type { SkillChange } from './schema/index.js';
export type SkillChangeLine = Omit<SkillChange, 'before' | 'after'>;
const MAX_LISTED = 50;

export function addSkillChange(change: Omit<SkillChange, 'id' | 'created' | 'undone'>): void {
  orm.insert(skillChanges).values({ ...change, created: Date.now() }).run();
}
export const skillChangesOf = (skill: string): SkillChangeLine[] => orm.select({ id: skillChanges.id, skill: skillChanges.skill, file: skillChanges.file, op: skillChanges.op, actor: skillChanges.actor, task_id: skillChanges.task_id, project_id: skillChanges.project_id, why: skillChanges.why, created: skillChanges.created, undone: skillChanges.undone }).from(skillChanges).where(eq(skillChanges.skill, skill)).orderBy(desc(skillChanges.id)).limit(MAX_LISTED).all();
export const tasksChangingSkill = (skill: string, projectId: string): number => orm.select({ n: countDistinct(skillChanges.task_id) }).from(skillChanges).where(and(eq(skillChanges.skill, skill), eq(skillChanges.project_id, projectId))).get()?.n ?? 0;
export const getSkillChange = (id: number): SkillChange | undefined => orm.select().from(skillChanges).where(eq(skillChanges.id, id)).get();
export function undoSkillChange(id: number): void { orm.update(skillChanges).set({ undone: Date.now() }).where(eq(skillChanges.id, id)).run(); }

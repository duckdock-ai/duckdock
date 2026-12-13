import { z } from 'zod';
import { PLAN_ACTIONS, type PlanItem } from '../shapes/plan.shared.js';
import { eq } from 'drizzle-orm';
import { orm } from './connection.js';
import './core.js';
import { taskPlans } from './schema/index.js';
import { readJson } from '../platform/stored.js';

const items: z.ZodType<PlanItem[]> = z.array(z.object({ file: z.string(), name: z.string(), action: z.enum(PLAN_ACTIONS), why: z.string() }));

export function planOf(taskId: string): PlanItem[] {
  const row = orm.select({ items: taskPlans.items }).from(taskPlans).where(eq(taskPlans.task_id, taskId)).get();
  if (!row) return [];
  return readJson(row.items, items, []);
}
export function savePlan(taskId: string, plan: PlanItem[]): void {
  const kept = { items: JSON.stringify(plan), updated: Date.now() };
  orm.insert(taskPlans).values({ ...kept, task_id: taskId }).onConflictDoUpdate({ target: taskPlans.task_id, set: kept }).run();
}

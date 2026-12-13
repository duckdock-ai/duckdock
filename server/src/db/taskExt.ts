import { and, eq, sql } from 'drizzle-orm';
import { orm } from './connection.js';
import { taskExt, type TaskExtRow } from './schema/index.js';

export type { TaskExtRow } from './schema/index.js';
export interface ExtValue { plugin: string; key: string; value: string; v: number }

export const extOfTask = (taskId: string): TaskExtRow[] => orm.select().from(taskExt).where(eq(taskExt.task_id, taskId)).all();
export const extOfField = (plugin: string, key: string): TaskExtRow[] => orm.select().from(taskExt).where(and(eq(taskExt.plugin_id, plugin), eq(taskExt.key, key))).all();
export function writeExt(taskId: string, values: ExtValue[], cleared: { plugin: string; key: string }[] = []) {
  const updated = Date.now();
  orm.transaction((tx) => {
    for (const { plugin, key } of cleared) tx.delete(taskExt).where(and(eq(taskExt.task_id, taskId), eq(taskExt.plugin_id, plugin), eq(taskExt.key, key))).run();
    for (const { plugin, key, value, v } of values) {
      tx.insert(taskExt).values({ task_id: taskId, plugin_id: plugin, key, value, v, updated }).onConflictDoUpdate({ target: [taskExt.task_id, taskExt.plugin_id, taskExt.key], set: { value, v, updated } }).run();
    }
  });
}
export function rewriteField(plugin: string, key: string, rows: { task_id: string; value: string }[], v: number) {
  const updated = Date.now();
  orm.transaction((tx) => {
    for (const row of rows) tx.update(taskExt).set({ value: row.value, v, updated }).where(and(eq(taskExt.task_id, row.task_id), eq(taskExt.plugin_id, plugin), eq(taskExt.key, key))).run();
  });
}
export const forgetTaskExt = (plugin: string) => { orm.delete(taskExt).where(eq(taskExt.plugin_id, plugin)).run(); };
export const pluginsWithTaskExt = (): string[] => orm.selectDistinct({ id: taskExt.plugin_id }).from(taskExt).all().map((row) => row.id);
export const taskExtRowsOf = (plugin: string): number => orm.select({ n: sql<number>`COUNT(*)`.mapWith(Number) }).from(taskExt).where(eq(taskExt.plugin_id, plugin)).get()?.n ?? 0;

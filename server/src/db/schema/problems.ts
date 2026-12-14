import { type AnySQLiteColumn, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projectId } from './projects.js';
import { tasks } from './tasks.js';

import type { ProblemPlace } from '../../shapes/problems.shared.js';

export const PROBLEM_PLACES = ['task', 'environment'] as const satisfies readonly ProblemPlace[];

export const problems = sqliteTable('problems', {
    id: text().primaryKey(),
    project_id: projectId(),
    task_id: text().references((): AnySQLiteColumn => tasks.id, { onDelete: 'cascade' }),
    place: text().$type<ProblemPlace>().notNull(),
    what: text().notNull(),
    seen: text().notNull().default(''),
    agent: text().notNull().default(''),
    run_id: text(),
    created: integer().notNull(),
    resolved: integer(),
    resolved_by: text(),
}, (table) => [
  index('problems_project').on(table.project_id, table.resolved),
]);

export type Problem = typeof problems.$inferSelect;

import { z } from 'zod';
import { PHASE_COLOURS, type Statechart, type StoredChart } from '../shapes/statechart.shared.js';
import { asc, eq } from 'drizzle-orm';
import { orm } from './connection.js';
import './core.js';
import { statecharts } from './schema/index.js';
import { readJson } from '../platform/stored.js';

const state = z.object({ id: z.string(), path: z.array(z.string()), phase: z.string(), start: z.boolean(), marks: z.array(z.number()) });
const step = z.object({ from: z.string(), to: z.string(), label: z.string() });
const chartShape: z.ZodType<Statechart> = z.object({
  title: z.string(),
  regions: z.array(z.object({ name: z.string(), states: z.array(state), steps: z.array(step) })),
  phases: z.record(z.string(), z.enum(PHASE_COLOURS)),
  bugs: z.array(z.object({ n: z.number(), rule: z.string(), sentence: z.string(), path: z.array(z.string()) })),
  distinct: z.number(),
  whole: z.boolean(),
});

type Row = typeof statecharts.$inferSelect;
export type KeptChart = Omit<StoredChart, 'stale' | 'covers' | 'outcome' | 'lacks'>;
function read(row: Row): KeptChart {
  return { id: row.id, project_id: row.project_id, task_id: row.task_id, path: row.path, title: row.title, passed: row.passed === 1, checked: row.checked, chart: readJson(row.chart, chartShape) ?? null, output: row.output };
}

export const chartsOf = (projectId: string): KeptChart[] => orm.select().from(statecharts).where(eq(statecharts.project_id, projectId)).orderBy(asc(statecharts.path)).all().map(read);
export function saveChart(c: Omit<KeptChart, 'id' | 'checked'>): void {
  const kept = { task_id: c.task_id, title: c.title, passed: c.passed ? 1 : 0, checked: Date.now(), chart: JSON.stringify(c.chart), output: c.output };
  orm.insert(statecharts).values({ ...kept, id: `${c.project_id}:${c.path}`, project_id: c.project_id, path: c.path }).onConflictDoUpdate({ target: statecharts.id, set: kept }).run();
}

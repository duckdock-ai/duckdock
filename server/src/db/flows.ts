import { and, desc, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import './core.js';
import { orm } from './connection.js';
import type { Billed } from '../shapes/tokens.shared.js';
import { flowRuns, flowSteps, flowVersions, pipelines, tasks, type FlowRun, type FlowStep, type FlowVersion, type NewFlowStep } from './schema/index.js';

export { RUN_STATES, STEP_STATES, type FlowRun, type FlowStep, type FlowVersion, type NewFlowStep } from './schema/index.js';
const rowid = (table: typeof flowRuns) => sql`${table}.rowid`;
export const flowStore = {
  run: (id: string): FlowRun | undefined => orm.select().from(flowRuns).where(eq(flowRuns.id, id)).get(),
  runsOfFlow: (flowId: string, limit: number): (FlowRun & { task_title: string | null })[] => orm.select({ run: flowRuns, task_title: tasks.title }).from(flowRuns).leftJoin(tasks, eq(tasks.id, flowRuns.task_id)).where(eq(flowRuns.flow_id, flowId)).orderBy(desc(flowRuns.started), desc(rowid(flowRuns))).limit(limit).all().map(({ run, task_title }) => ({ ...run, task_title })),
  runsOf: (taskId: string): FlowRun[] => orm.select().from(flowRuns).where(eq(flowRuns.task_id, taskId)).orderBy(desc(flowRuns.started), desc(rowid(flowRuns))).all(),
  addRun(r: FlowRun) { orm.insert(flowRuns).values(r).run(); },
  endRun: (id: string, status: FlowRun['status'], at: number) => { orm.update(flowRuns).set({ status, ended: at }).where(and(eq(flowRuns.id, id), isNull(flowRuns.ended))).run(); },
  steps: (runId: string): FlowStep[] => orm.select().from(flowSteps).where(eq(flowSteps.run_id, runId)).orderBy(flowSteps.seq).all(),
  answered: (flowId: string, limit: number): Pick<FlowStep, 'name' | 'output'>[] => orm.select({ name: flowSteps.name, output: flowSteps.output }).from(flowSteps).innerJoin(flowRuns, eq(flowRuns.id, flowSteps.run_id)).where(and(eq(flowRuns.flow_id, flowId), eq(flowSteps.status, 'done'), ne(flowSteps.output, ''))).orderBy(desc(flowSteps.started)).limit(limit).all(),
  lastDone: (taskId: string, kind: string): FlowStep | undefined => orm.select({ step: flowSteps }).from(flowSteps).innerJoin(flowRuns, eq(flowRuns.id, flowSteps.run_id)).where(and(eq(flowRuns.task_id, taskId), eq(flowSteps.kind, kind), eq(flowSteps.status, 'done'))).orderBy(desc(flowSteps.started)).limit(1).get()?.step,
  openStep: (runId: string): FlowStep | undefined => orm.select().from(flowSteps).where(and(eq(flowSteps.run_id, runId), eq(flowSteps.status, 'running'))).orderBy(desc(flowSteps.seq)).limit(1).get(),
  addStep(st: NewFlowStep) { orm.insert(flowSteps).values(st).run(); },
  endStep(id: string, f: Pick<FlowStep, 'status' | 'outcome' | 'output' | 'note' | 'ended'>) { orm.update(flowSteps).set(f).where(eq(flowSteps.id, id)).run(); },
  moveRun: (id: string, versionId: string) => { orm.update(flowRuns).set({ version_id: versionId }).where(and(eq(flowRuns.id, id), isNull(flowRuns.ended))).run(); },
  addInterruption: (id: string): number => orm.update(flowSteps).set({ interrupted: sql`${flowSteps.interrupted} + 1` }).where(eq(flowSteps.id, id)).returning({ interrupted: flowSteps.interrupted }).get()?.interrupted ?? 0,
  addTry: (id: string) => { orm.update(flowSteps).set({ tries: sql`${flowSteps.tries} + 1` }).where(eq(flowSteps.id, id)).run(); },
  giveTryBack: (id: string) => { orm.update(flowSteps).set({ tries: sql`MAX(${flowSteps.tries} - 1, 0)` }).where(eq(flowSteps.id, id)).run(); },
  addTokens: (id: string, spent: Billed) => { orm.update(flowSteps).set({ tokens_in: sql`${flowSteps.tokens_in} + ${spent.tokens_in}`, tokens_out: sql`${flowSteps.tokens_out} + ${spent.tokens_out}`, cache_read: sql`${flowSteps.cache_read} + ${spent.cache_read ?? 0}`, cache_write: sql`${flowSteps.cache_write} + ${spent.cache_write ?? 0}`, cache_write_hour: sql`${flowSteps.cache_write_hour} + ${spent.cache_write_hour ?? 0}`, weighted: sql`${flowSteps.weighted} + ${spent.weighted ?? 0}` }).where(eq(flowSteps.id, id)).run(); },
  version: (id: string): FlowVersion | undefined => orm.select().from(flowVersions).where(eq(flowVersions.id, id)).get(),
  versionsOf: (flowId: string): FlowVersion[] => orm.select().from(flowVersions).where(eq(flowVersions.flow_id, flowId)).orderBy(desc(flowVersions.n)).all(),
  addVersion(v: FlowVersion) { orm.insert(flowVersions).values(v).run(); },
  publish(flowId: string, versionId: string) { orm.update(pipelines).set({ published_id: versionId }).where(eq(pipelines.id, flowId)).run(); announce({ type: 'state' }); },
  pinned: (): { task_id: string; version_id: string }[] => orm.select({ task_id: flowRuns.task_id, version_id: flowRuns.version_id }).from(flowRuns).where(and(isNull(flowRuns.ended), isNotNull(flowRuns.task_id), ne(flowRuns.version_id, ''))).all().flatMap((row) => (row.task_id ? [{ task_id: row.task_id, version_id: row.version_id }] : [])),
};

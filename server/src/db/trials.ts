import { and, desc, eq, lt } from 'drizzle-orm';
import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import { TRIAL_SOURCES, type Trial, type TrialStep } from '../shapes/trial.shared.js';
import { orm } from './connection.js';
import { storedEdges, storedStages } from './pipelines.js';
import { flowSteps, flowRuns, flowTrials, tasks, type FlowTrialRow } from './schema/index.js';

const TRIALS_KEPT = 20;
const trialStep = z.object({ step: z.string(), name: z.string(), kind: z.string(), source: z.enum(TRIAL_SOURCES), outcome: z.string().nullable(), note: z.string(), output: z.unknown(), from: z.string().nullable(), on: z.string().nullable(), started: z.number(), ended: z.number() });
const trialGraph = z.object({ stages: storedStages, edges: storedEdges });
const toTrial = (row: FlowTrialRow): Trial => ({ ...row, graph: readJson(row.graph, trialGraph, { stages: [], edges: [] }), steps: readJson(row.steps, z.array(trialStep), []).map((s): TrialStep => ({ ...s, output: s.output ?? null })) });

export const trialStore = {
  add(trial: Trial) {
    orm.insert(flowTrials).values({ ...trial, graph: JSON.stringify(trial.graph), steps: JSON.stringify(trial.steps) }).run();
    const kept = orm.select({ started: flowTrials.started }).from(flowTrials).where(eq(flowTrials.flow_id, trial.flow_id)).orderBy(desc(flowTrials.started)).limit(TRIALS_KEPT).all().at(-1);
    if (kept) orm.delete(flowTrials).where(and(eq(flowTrials.flow_id, trial.flow_id), lt(flowTrials.started, kept.started))).run();
  },
  of: (flowId: string, limit: number): Trial[] => orm.select().from(flowTrials).where(eq(flowTrials.flow_id, flowId)).orderBy(desc(flowTrials.started)).limit(limit).all().map(toTrial),
  one: (id: string): Trial | undefined => { const row = orm.select().from(flowTrials).where(eq(flowTrials.id, id)).get(); return row && toTrial(row); },
  passesOf: (flowId: string, nodeId: string, limit: number) => orm.select({ run_id: flowSteps.run_id, task_title: tasks.title, outcome: flowSteps.outcome, note: flowSteps.note, output: flowSteps.output, ended: flowSteps.ended })
    .from(flowSteps).innerJoin(flowRuns, eq(flowRuns.id, flowSteps.run_id)).leftJoin(tasks, eq(tasks.id, flowRuns.task_id))
    .where(and(eq(flowRuns.flow_id, flowId), eq(flowSteps.node_id, nodeId), eq(flowSteps.status, 'done'))).orderBy(desc(flowSteps.started)).limit(limit).all(),
};

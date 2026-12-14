import { z } from 'zod';
import { announce } from '../platform/bus.js';
import { readJson } from '../platform/stored.js';
import { MAX_CANVAS_NOTE_CHARS, NOTE_COLORS, PASS } from '../shapes/pipeline.shared.js';
import { MAX_GROUP_ABOUT_CHARS, MAX_GROUP_NAME_CHARS, MAX_GROUPS } from '../shapes/stepGroups.shared.js';
import type { StepPins } from '../shapes/trial.shared.js';
import { asc, eq } from 'drizzle-orm';
import { newId } from './core.js';
import { orm } from './connection.js';
import { flowTrials, flowVersions, pipelines, projects } from './schema/index.js';
import { type Pipeline, type PipelineEdge, type PipelineLayout, type Stage, type StartForm } from './types.js';

type PipelineRow = typeof pipelines.$inferSelect;
export const storedStages = z.array(z.object({ id: z.string() }).loose())
  .transform((steps) => steps as unknown as Stage[]);
export const storedEdges = z.array(z.object({ from: z.string(), to: z.string(), on: z.string().default(PASS) }));
export const noLayout = (): PipelineLayout => ({ steps: {}, bends: {} });
const canvasNote = z.object({ x: z.number(), y: z.number(), w: z.number().positive(), h: z.number().positive(), text: z.string().max(MAX_CANVAS_NOTE_CHARS), color: z.enum(NOTE_COLORS) });
const stepGroup = z.object({ name: z.string().trim().min(1).max(MAX_GROUP_NAME_CHARS), description: z.string().max(MAX_GROUP_ABOUT_CHARS).optional(), steps: z.array(z.string()).min(1) });
export const storedLayout = z.object({ steps: z.record(z.string(), z.object({ x: z.number(), y: z.number() })), bends: z.record(z.string(), z.array(z.number())), notes: z.record(z.string(), canvasNote).optional(), groups: z.record(z.string(), stepGroup).refine((groups) => Object.keys(groups).length <= MAX_GROUPS, { message: 'too many groups' }).optional() });
export const storedForm = z.record(z.string(), z.unknown()).nullable();
export const storedPins = z.record(z.string(), z.object({ outcome: z.string(), note: z.string(), output: z.unknown(), at: z.number(), from: z.string().nullable() })).transform((pins): StepPins => Object.fromEntries(Object.entries(pins).map(([id, pin]) => [id, { ...pin, output: pin.output ?? null }])));
const stagesOf = (r: PipelineRow): Stage[] => readJson(r.stages, storedStages, []);
const edgesOf = (r: PipelineRow): PipelineEdge[] => readJson(r.edges, storedEdges, []);
const toPipeline = (r: PipelineRow): Pipeline => ({ ...r, stages: stagesOf(r), edges: edgesOf(r), layout: readJson(r.layout, storedLayout, noLayout()), inputs: r.inputs ? readJson(r.inputs, storedForm, null) : null, pins: readJson(r.pins, storedPins, {}) });
export const listPipelines = (): Pipeline[] => orm.select().from(pipelines).orderBy(asc(pipelines.created)).all().map(toPipeline);
export function getPipeline(id: string | null) {
  const r = id ? orm.select().from(pipelines).where(eq(pipelines.id, id)).get() : undefined;
  return r && toPipeline(r);
}
export const DEFAULT_LOOPS = 2;
export type PipelineInput = { name: string; purpose?: string; stages: Stage[]; edges: PipelineEdge[]; layout?: PipelineLayout; max_loops?: number; failure_flow_id?: string | null; inputs?: StartForm | null; pins?: StepPins };
export function createPipeline(p: PipelineInput) {
  const row = orm.insert(pipelines).values({ id: newId(), name: p.name, purpose: p.purpose ?? '', stages: JSON.stringify(p.stages), edges: JSON.stringify(p.edges), layout: JSON.stringify(p.layout ?? noLayout()), max_loops: p.max_loops ?? DEFAULT_LOOPS, created: Date.now(), inputs: p.inputs ? JSON.stringify(p.inputs) : '' }).returning().get();
  announce({ type: 'state' });
  return toPipeline(row);
}
export function updatePipeline(id: string, f: Partial<PipelineInput>) {
  const change = {
    ...(f.name ? { name: f.name } : {}),
    ...(f.purpose !== undefined ? { purpose: f.purpose } : {}),
    ...(f.stages ? { stages: JSON.stringify(f.stages) } : {}),
    ...(f.edges ? { edges: JSON.stringify(f.edges) } : {}),
    ...(f.layout ? { layout: JSON.stringify(f.layout) } : {}),
    ...(f.max_loops !== undefined ? { max_loops: f.max_loops } : {}),
    ...(f.failure_flow_id !== undefined ? { failure_flow_id: f.failure_flow_id } : {}),
    ...(f.inputs !== undefined ? { inputs: f.inputs ? JSON.stringify(f.inputs) : '' } : {}),
    ...(f.pins ? { pins: JSON.stringify(f.pins) } : {}),
  };
  if (Object.keys(change).length) orm.update(pipelines).set(change).where(eq(pipelines.id, id)).run();
  announce({ type: 'state' });
}
export function deletePipeline(id: string) {
  orm.transaction((tx) => {
    tx.delete(pipelines).where(eq(pipelines.id, id)).run();
    tx.delete(flowVersions).where(eq(flowVersions.flow_id, id)).run();
    tx.delete(flowTrials).where(eq(flowTrials.flow_id, id)).run();
    tx.update(projects).set({ pipeline_id: null }).where(eq(projects.pipeline_id, id)).run();
  });
  announce({ type: 'state' });
}

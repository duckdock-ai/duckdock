import { stableJson } from './stableJson.shared.js';
import { START, type Stage } from './pipeline.shared.js';

export const MAX_PIN_CHARS = 100_000;
export const MAX_PIN_NOTE_CHARS = 2000;
export const TRIAL_ENDS = ['done', 'stuck', 'held', 'waits', 'unpinned', 'limit', 'broke'] as const;
export type TrialEnd = (typeof TRIAL_ENDS)[number];
export const TRIAL_SOURCES = ['ran', 'pinned', 'off', 'held', 'waits', 'unpinned', 'broke'] as const;
export type TrialSource = (typeof TRIAL_SOURCES)[number];

export interface StepPin { outcome: string; note: string; output: unknown; at: number; from: string | null }
export type StepPins = Record<string, StepPin>;
export interface TrialStep { step: string; name: string; kind: string; source: TrialSource; outcome: string | null; note: string; output: unknown; from: string | null; on: string | null; started: number; ended: number }
interface Line { from: string; to: string; on: string }
export interface TrialGraph { stages: Stage[]; edges: Line[] }
export interface Trial { id: string; flow_id: string; project_id: string; task_id: string | null; task_title: string; author: string; ended_by: TrialEnd; why: string; graph: TrialGraph; steps: TrialStep[]; started: number; ended: number }

export const OUTDATED = ['settings', 'inputs', 'pin', 'loop'] as const;
export type Outdated = (typeof OUTDATED)[number];
export interface RanStep { step: string; started: number; pinned: boolean }

const settingsOf = (stage: Stage) => stableJson({ kind: stage.kind, agent: stage.agent_id, settings: stage.settings ?? {}, skills: stage.skills ?? [], limits: stage.limits ?? {}, members: stage.members ?? [] });
const incoming = (graph: TrialGraph, id: string) => graph.edges.filter((e) => e.to === id).map((e) => `${e.from}:${e.on}:${graph.stages.find((s) => s.id === e.from)?.policy?.off === true}`).sort().join('|');

function ancestors(graph: TrialGraph, id: string): Set<string> {
  const seen = new Set<string>();
  for (let wave = [id]; wave.length;) {
    wave = graph.edges.filter((e) => wave.includes(e.to) && e.from !== START && !seen.has(e.from)).map((e) => e.from);
    for (const one of wave) seen.add(one);
  }
  seen.delete(id);
  return seen;
}

function whyOutdated(ran: TrialGraph, now: TrialGraph, step: RanStep, pins: StepPins): Outdated | null {
  const before = ran.stages.find((s) => s.id === step.step);
  const after = now.stages.find((s) => s.id === step.step);
  if (!before || !after) return null;
  if (settingsOf(before) !== settingsOf(after)) return 'settings';
  if (incoming(ran, step.step) !== incoming(now, step.step)) return 'inputs';
  const own = pins[step.step];
  if (step.pinned ? !own || own.at > step.started : !!own) return 'pin';
  return [...ancestors(now, step.step)].some((id) => (pins[id]?.at ?? 0) > step.started) ? 'pin' : null;
}

function depths(graph: TrialGraph): Map<string, number> {
  const depth = new Map<string, number>([[START, 0]]);
  for (let wave = [START], d = 1; wave.length; d += 1) {
    wave = graph.edges.filter((e) => wave.includes(e.from) && !depth.has(e.to)).map((e) => e.to);
    for (const one of wave) depth.set(one, d);
  }
  return depth;
}

function loopEntries(graph: TrialGraph, dirty: string[]): string[] {
  const depth = depths(graph);
  return dirty.flatMap((id) => {
    const back = ancestors(graph, id);
    const around = [...back].filter((one) => ancestors(graph, one).has(id));
    if (!around.length) return [];
    const entry = [...around, id].sort((a, b) => (depth.get(a) ?? Infinity) - (depth.get(b) ?? Infinity))[0];
    return entry && entry !== id ? [entry] : [];
  });
}

export function outdatedSteps(ran: TrialGraph, now: TrialGraph, steps: RanStep[], pins: StepPins): Record<string, Outdated> {
  const latest = new Map(steps.map((step) => [step.step, step]));
  const marks: Record<string, Outdated> = {};
  for (const step of latest.values()) {
    const why = whyOutdated(ran, now, step, pins);
    if (why) marks[step.step] = why;
  }
  for (const entry of loopEntries(now, Object.keys(marks))) if (latest.has(entry)) marks[entry] ??= 'loop';
  return marks;
}

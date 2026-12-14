import type { Project, Stage, Task } from '../db/types.js';
import type { Performer } from '../shapes/performers.shared.js';
import type { Held, StepResult } from '../shapes/stepResult.shared.js';
import type { Tried } from '../shapes/stepValues.shared.js';
import { STEP_SECTIONS, type StepSection } from '../shapes/steps.shared.js';

export interface StepOutcome {
  id: string;
  to: 'next' | 'author' | 'start';
  rework?: boolean;
  failure?: boolean;
  when?: OutcomeWhen;
}
export interface OutcomeWhen { setting: string; is: string }
export interface StepWords { label: string; hint?: string; example?: string }
export interface StepSetting { id: string; required?: boolean; pick?: 'service' | 'method' | 'action' | 'command' | 'branch' | 'checks' | 'cases' | 'form' | 'pipeline' | 'field'; choices?: readonly string[]; fallback?: string; values?: boolean; long?: boolean; words?: Record<string, StepWords> }
export interface StepType {
  id: string;
  performer: Performer;
  section: StepSection;
  outcomes: StepOutcome[];
  readOnly?: boolean;
  standard?: 'after-work' | 'last' | 'delivery' | 'pull-delivery';
  merges?: boolean;
  records?: string[];
  delivers?: boolean;
  how?: 'knowledgeHow';
  ask?: 'knowledgeAsk';
  tools?: string[];
  timed?: boolean;
  idles?: boolean;
  proves?: boolean;
  needsProof?: boolean;
  joins?: boolean;
  takes?: boolean;
  settings?: StepSetting[];
  inputs?: string;
  words?: Record<string, StepWords>;
}

export interface TryOut { stage: Pick<Stage, 'name' | 'settings'>; task: Task | null; author: string }
export interface StepRun {
  idle?: (project: Project) => boolean;
  inWorktree?: true;
  trial?: true;
  tryOut?: (asked: TryOut) => Promise<Tried | Held>;
  run: (ctx: { task: Task; project: Project; stage: Stage; timeoutMs: number; signal?: AbortSignal }) => Promise<StepResult>;
}

const types = new Map<string, StepType>();
const runs = new Map<string, StepRun>();

export const stepTypes = (): StepType[] => [...types.values()];
export const stepType = (kind: string): StepType | undefined => types.get(kind);
export const stepRun = (kind: string): StepRun | undefined => runs.get(kind);
export const stepRuns = (): [string, StepRun][] => [...runs.entries()];

export function addStepType(type: StepType): () => void {
  if (types.has(type.id)) throw new Error(`the step type "${type.id}" is already registered`);
  if (!STEP_SECTIONS.includes(type.section)) throw new Error(`the step type "${type.id}" needs a section: one of ${STEP_SECTIONS.join(', ')}`);
  types.set(type.id, type);
  return () => { types.delete(type.id); };
}

export function addStepRun(kind: string, run: StepRun): () => void {
  if (!types.has(kind)) throw new Error(`no step type "${kind}" to perform`);
  if (runs.has(kind)) throw new Error(`the step type "${kind}" already has a performer`);
  runs.set(kind, run);
  return () => { runs.delete(kind); };
}

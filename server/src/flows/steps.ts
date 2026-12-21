import { byAgent, type Performer } from '../shapes/performers.shared.js';
import { stepRun, stepType, stepTypes, type StepOutcome, type StepType, type StepWords } from './stepRegistry.js';
import type { PipelineEdge, Project, Stage } from '../db.js';

import { END, PASS, START } from '../shapes/pipeline.shared.js';
import { STEP, takesTaskAgent } from '../shapes/steps.shared.js';

export { START, PASS, END } from '../shapes/pipeline.shared.js';

export type { Performer };
export type { StepOutcome, StepSetting, StepType } from './stepRegistry.js';
export { stepType, stepTypes } from './stepRegistry.js';


export const skipped = (stage: Stage, project: Project): boolean => stage.policy?.off === true || stepRun(stage.kind)?.idle?.(project) === true;
export const provesAt = (s: Stage): boolean => stepType(s.kind)?.proves === true;
export const needsProofAt = (s: Stage): boolean => !provesAt(s) && stepType(s.kind)?.needsProof === true;
export const isAuthor = (s: Stage) => byAgent(stepType(s.kind)) && !stepType(s.kind)?.readOnly;
export const authorType = () => stepTypes().find((t) => byAgent(t) && !t.readOnly)?.id ?? '';
export const standardType = (place: StepType['standard']) => stepTypes().find((t) => t.standard === place);
export const recordsEvidence = (kind: string, evidence: string): boolean => stepType(kind)?.records?.includes(evidence) === true;
export const stageHas = (stage: Pick<Stage, 'kind'>, word: string): boolean => stage.kind === word || recordsEvidence(stage.kind, word);

export function chainTarget(stages: Stage[], i: number, outcome: StepOutcome): string | undefined {
  if (outcome.to === 'next') return stages[i + 1]?.id ?? END;
  if (outcome.to === 'start') return stages[0]?.id;
  return stages.slice(0, i).findLast(isAuthor)?.id;
}

export function chainEdges(stages: Stage[]): PipelineEdge[] {
  const edges: PipelineEdge[] = [];
  stages.forEach((s, i) => {
    if (i === 0) edges.push({ from: START, to: s.id, on: PASS });
    for (const o of stepType(s.kind)?.outcomes ?? []) {
      const to = chainTarget(stages, i, o);
      if (to && to !== s.id) edges.push({ from: s.id, to, on: o.id });
    }
  });
  return edges;
}

export type StepNames = Record<string, string>;
const made = (type: StepType, id: () => string, names: StepNames): Stage => ({ id: id(), name: names[type.id] ?? type.id, agent_id: '', kind: type.id });
export function standardRoute(stages: Stage[], id: () => string, names: StepNames, delivery = standardType('delivery')): Stage[] {
  const after = standardType('after-work');
  const last = standardType('last');
  const out: Stage[] = [];
  stages.forEach((s, i) => {
    out.push(s);
    if (after && isAuthor(s) && stages[i + 1]?.kind !== after.id) out.push(made(after, id, names));
  });
  const before = standardType('before-person');
  if (before && delivery?.merges === true && lacksDelivery(out)) out.push(made(before, id, names));
  if (last && out.length && !out.some((s) => s.kind === last.id)) out.push(made(last, id, names));
  if (delivery && lacksDelivery(out)) out.push(made(delivery, id, names));
  return out;
}

export const WATCHING_IDS = { check: '$check', delivery: '$delivery', watch: '$watch' } as const;
export function watchingRoute(stages: Stage[], delivery: StepType, watch: StepType, names: StepNames): Stage[] {
  const after = standardType('after-work');
  return [...stages, ...(after ? [made(after, () => WATCHING_IDS.check, names)] : []), made(delivery, () => WATCHING_IDS.delivery, names), made(watch, () => WATCHING_IDS.watch, names)];
}

export function readingRoute(stages: Stage[], id: () => string, names: StepNames): Stage[] {
  const last = standardType('last');
  return last ? [...stages, made(last, id, names)] : stages;
}

export const delivers = (s: Stage) => stepType(s.kind)?.delivers === true;
const lacksDelivery = (stages: Stage[]) => stages.some(isAuthor) && !stages.some(delivers);
export const writesFiles = (s: Stage): boolean => (isAuthor(s) && s.limits?.files !== 'read') || stepType(s.kind)?.merges === true || delivers(s) || stepType(s.kind)?.takes === true;
export const deliveryId = (humanId: string) => `${humanId}-delivery`;
export const writesWork = (s: Stage): boolean => (isAuthor(s) && s.limits?.files !== 'read') || stepType(s.kind)?.takes === true || s.kind === STEP.command;
export const ENDS = ['delivers', 'keeps', 'result'] as const;
export type Ends = (typeof ENDS)[number];
export const endsOf = (stages: Stage[], writes: (s: Stage) => boolean = writesWork): Ends => (stages.some(delivers) ? 'delivers' : stages.some(writes) ? 'keeps' : 'result');
export const changesFilesAt = (ends: Ends): boolean => ends !== 'result';
export const workBy = <T extends { stages: Stage[] }>(flow: T, agentId: string | null | undefined): T => (agentId ? { ...flow, stages: flow.stages.map((s) => (takesTaskAgent(s) ? { ...s, agent_id: agentId } : s)) } : flow);

const said = (words: Record<string, StepWords> | undefined, language: string): StepWords | null => words?.[language] ?? words?.en ?? null;
export const stepTypeList = (language: string) => stepTypes().map((t) => ({ id: t.id, performer: t.performer, section: t.section, read_only: t.readOnly === true, timed: t.timed === true, joins: t.joins === true, tries: stepRun(t.id)?.tryOut !== undefined, settings: (t.settings ?? []).map(({ words, ...s }) => ({ ...s, words: said(words, language) })), words: said(t.words, language), outcomes: t.outcomes.map((o) => ({ id: o.id, to: o.to, rework: o.rework === true, failure: o.failure === true, ...(o.when ? { when: o.when } : {}) })) }));

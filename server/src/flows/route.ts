import { outcomesOf } from '../shapes/outcomes.shared.js';
import { byDock, byHuman } from '../shapes/performers.shared.js';
import type { Pipeline, PipelineEdge, Stage } from '../db.js';
import { PASS, START } from '../shapes/pipeline.shared.js';
import { delivers, END, isAuthor, needsProofAt, provesAt, stageHas, stepType, writesWork } from './steps.js';
import { STEP } from '../shapes/steps.shared.js';
import { forkProblems, joinFor, linesFrom, type ForkProblem } from '../shapes/fork.shared.js';

export type Flow = Pick<Pipeline, 'stages' | 'edges' | 'max_loops'>;
export type Move =
  | { kind: 'done' }
  | { kind: 'stuck'; why: 'noReworkLine' | 'noWayOut' | 'loopsExhausted' }
  | { kind: 'step'; next: Stage; loops: number; rework: boolean }
  | { kind: 'fork'; lines: string[]; join: Stage; loops: number; rework: boolean };

export const lineFrom = (edges: PipelineEdge[], from: string, on: string) => edges.find((e) => e.from === from && e.on === on)?.to;
export const stageAt = (flow: Pick<Flow, 'stages'>, id: string | null | undefined) => flow.stages.find((s) => s.id === id);
export const outcomeKind = (stage: Stage, outcome: string) => outcomesOf(stepType(stage.kind)?.outcomes, stage).find((o) => o.id === outcome);
const isPerson = (stage: Stage) => byHuman(stepType(stage.kind));
export const isJoin = (stage: Stage): boolean => stepType(stage.kind)?.joins === true;

export const firstLine = (flow: Pick<Flow, 'stages' | 'edges'>): string | undefined => {
  const lines = linesFrom(flow.edges, START, PASS);
  return lines.length > 1 ? joinFor(flow, START, PASS, isJoin) : lines[0];
};

export function entryOf(flow: Flow, stageId: string | null): Stage | undefined {
  const at = stageAt(flow, stageId);
  const returned = at && isPerson(at) ? stageAt(flow, lineFrom(flow.edges, at.id, 'changes')) : at;
  return returned ?? stageAt(flow, firstLine(flow));
}

export function pastIdle(flow: Flow, line: string, idle: (stage: Stage) => boolean) {
  let to: string | undefined = line;
  let next = stageAt(flow, to);
  for (let hops = 0; next && idle(next) && hops < flow.stages.length; hops++) {
    to = lineFrom(flow.edges, next.id, PASS);
    next = stageAt(flow, to);
  }
  return { to, next };
}

const looksAtChange = (s: Stage): boolean => provesAt(s) || delivers(s) || stepType(s.kind)?.merges === true || stageHas(s, STEP.review);
export function changeLookedAtAfter(flow: Pick<Flow, 'stages' | 'edges'>, from: Stage): boolean {
  const seen = new Set<string>([from.id]);
  const walk = (id: string): boolean => flow.edges.some((e) => {
    if (e.from !== id || e.on !== PASS || seen.has(e.to)) return false;
    seen.add(e.to);
    const next = stageAt(flow, e.to);
    return !!next && (looksAtChange(next) || walk(next.id));
  });
  return walk(from.id);
}

export function personAfter(flow: Pick<Flow, 'stages' | 'edges'>, from: Stage): boolean {
  const seen = new Set<string>([from.id]);
  for (let next = stageAt(flow, lineFrom(flow.edges, from.id, PASS)); next && !seen.has(next.id); next = stageAt(flow, lineFrom(flow.edges, next.id, PASS))) {
    const type = stepType(next.kind);
    if (byHuman(type)) return true;
    if (!byDock(type)) return false;
    seen.add(next.id);
  }
  return false;
}

export function moveBy(flow: Flow, from: Stage, outcome: string, loops: number, idle: (stage: Stage) => boolean): Move {
  const rework = outcomeKind(from, outcome)?.rework === true;
  const lines = linesFrom(flow.edges, from.id, outcome);
  const line = lines[0];
  if (!line) return { kind: 'stuck', why: rework ? 'noReworkLine' : 'noWayOut' };
  if (rework && loops >= flow.max_loops) return { kind: 'stuck', why: 'loopsExhausted' };
  if (lines.length > 1) {
    const join = stageAt(flow, joinFor(flow, from.id, outcome, isJoin));
    return join ? { kind: 'fork', lines, join, loops: loops + (rework ? 1 : 0), rework } : { kind: 'stuck', why: 'noWayOut' };
  }
  const { to, next } = pastIdle(flow, line, idle);
  if (to === END) return { kind: 'done' };
  if (!next) return { kind: 'stuck', why: 'noWayOut' };
  return { kind: 'step', next, loops: loops + (rework ? 1 : 0), rework };
}

export const nextOf = (move: Extract<Move, { kind: 'step' | 'fork' }>): Stage => (move.kind === 'fork' ? move.join : move.next);

export type FlowProblem =
  | { kind: 'noStart' }
  | { kind: 'unreached'; step: string }
  | { kind: 'noLine'; step: string; outcome: string }
  | { kind: 'noProof'; author: string; step: string }
  | { kind: 'endless'; step: string }
  | { kind: 'noWriter'; step: string }
  | ForkProblem;

function unprovenAfter(author: Stage, flow: Pick<Flow, 'stages' | 'edges'>): FlowProblem[] {
  const seen = new Set<string>();
  const trusting: string[] = [];
  const walk = (from: string) => {
    for (const e of flow.edges) {
      if (e.from !== from || e.on !== PASS || seen.has(e.to)) continue;
      seen.add(e.to);
      const next = stageAt(flow, e.to);
      if (!next || !stepType(next.kind) || provesAt(next) || isAuthor(next)) continue;
      if (needsProofAt(next)) trusting.push(next.name); else walk(next.id);
    }
  };
  walk(author.id);
  return trusting.map((step) => ({ kind: 'noProof', author: author.name, step }));
}

function endlessFrom(start: Stage, flow: Pick<Flow, 'stages' | 'edges'>): boolean {
  const seen = new Set<string>();
  const walk = (from: string): boolean => {
    for (const e of flow.edges) {
      const next = stageAt(flow, e.to);
      if (e.from !== from || !next || isPerson(next) || (outcomeKind(stageAt(flow, from) ?? start, e.on)?.rework && !isJoin(next))) continue;
      if (next.id === start.id) return true;
      if (!seen.has(next.id)) { seen.add(next.id); if (walk(next.id)) return true; }
    }
    return false;
  };
  return !isPerson(start) && walk(start.id);
}

function writerBefore(target: Stage, flow: Pick<Flow, 'stages' | 'edges'>, writes: (s: Stage) => boolean): boolean {
  const seen = new Set<string>([target.id]);
  const walk = (to: string): boolean => flow.edges.some((e) => {
    if (e.to !== to || seen.has(e.from)) return false;
    seen.add(e.from);
    const from = stageAt(flow, e.from);
    return !!from && (writes(from) || walk(from.id));
  });
  return walk(target.id);
}

export function flowProblems(flow: Pick<Flow, 'stages' | 'edges'>, writes: (s: Stage) => boolean = writesWork): FlowProblem[] {
  const first = lineFrom(flow.edges, START, PASS);
  if (!first) return [{ kind: 'noStart' }];
  const reached = new Set<string>();
  const walk = (id: string) => { if (id === END || reached.has(id)) return; reached.add(id); for (const e of flow.edges) if (e.from === id) walk(e.to); };
  for (const line of linesFrom(flow.edges, START, PASS)) walk(line);
  const problems: FlowProblem[] = [];
  for (const s of flow.stages) {
    if (!reached.has(s.id)) { problems.push({ kind: 'unreached', step: s.name }); continue; }
    for (const o of outcomesOf(stepType(s.kind)?.outcomes, s)) if (!flow.edges.some((e) => e.from === s.id && e.on === o.id)) problems.push({ kind: 'noLine', step: s.name, outcome: o.id });
    if (isAuthor(s) && writes(s)) problems.push(...unprovenAfter(s, flow));
    if (endlessFrom(s, flow)) problems.push({ kind: 'endless', step: s.name });
    if (delivers(s) && !writerBefore(s, flow, writes)) problems.push({ kind: 'noWriter', step: s.name });
  }
  return [...problems, ...forkProblems(flow, isJoin)];
}

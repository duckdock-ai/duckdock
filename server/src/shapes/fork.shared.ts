import { END } from './pipeline.shared.js';

export interface ForkLine { from: string; to: string; on: string }
export interface ForkStep { id: string }
export interface ForkGraph<S extends ForkStep> { stages: S[]; edges: ForkLine[] }
export interface Fork { from: string; on: string }

export const lineId = (line: ForkLine): string => `${line.from}:${line.on}:${line.to}`;
export const linesFrom = (edges: ForkLine[], from: string, on: string): string[] => [...new Set(edges.filter((e) => e.from === from && e.on === on).map((e) => e.to))];

function distancesFrom(edges: ForkLine[], start: string, avoid: string, stopAt?: string): Map<string, number> {
  const seen = new Map<string, number>();
  let wave = start === END || start === avoid ? [] : [start];
  for (let depth = 0; wave.length; depth++) {
    for (const id of wave) seen.set(id, depth);
    const next = wave.filter((id) => id !== stopAt).flatMap((id) => edges.filter((e) => e.from === id).map((e) => e.to));
    wave = [...new Set(next)].filter((id) => id !== END && id !== avoid && !seen.has(id));
  }
  return seen;
}

export function joinFor<S extends ForkStep>(graph: ForkGraph<S>, from: string, on: string, isJoin: (stage: S) => boolean): string | undefined {
  const targets = linesFrom(graph.edges, from, on);
  if (targets.length < 2) return undefined;
  const reached = targets.map((to) => distancesFrom(graph.edges, to, from));
  const far = (id: string) => reached.reduce((sum, one) => sum + (one.get(id) ?? 0), 0);
  const met = graph.stages.filter((stage) => isJoin(stage) && reached.every((one) => one.has(stage.id)));
  return met.sort((x, y) => far(x.id) - far(y.id))[0]?.id;
}

export const regionFrom = (edges: ForkLine[], start: string, join: string): Set<string> => new Set(distancesFrom(edges, start, join).keys());

export const forksOf = (edges: ForkLine[]): Fork[] => {
  const keys = new Map<string, Fork>();
  for (const e of edges) keys.set(`${e.from}:${e.on}`, { from: e.from, on: e.on });
  return [...keys.values()].filter((fork) => linesFrom(edges, fork.from, fork.on).length > 1);
};

export type ForkProblem =
  | { kind: 'forkNoJoin'; step: string; outcome: string }
  | { kind: 'forkLoops'; step: string; outcome: string }
  | { kind: 'joinShared'; step: string };

export function forkProblems<S extends ForkStep & { name: string }>(graph: ForkGraph<S>, isJoin: (stage: S) => boolean): ForkProblem[] {
  const nameOf = (id: string) => graph.stages.find((s) => s.id === id)?.name ?? id;
  const problems: ForkProblem[] = [];
  const joined = new Map<string, number>();
  for (const fork of forksOf(graph.edges)) {
    const join = joinFor(graph, fork.from, fork.on, isJoin);
    if (!join) { problems.push({ kind: 'forkNoJoin', step: nameOf(fork.from), outcome: fork.on }); continue; }
    joined.set(join, (joined.get(join) ?? 0) + 1);
    const region = new Set<string>();
    for (const to of linesFrom(graph.edges, fork.from, fork.on)) for (const id of distancesFrom(graph.edges, to, '', join).keys()) region.add(id);
    if (region.has(fork.from)) problems.push({ kind: 'forkLoops', step: nameOf(fork.from), outcome: fork.on });
  }
  for (const [join, count] of joined) if (count > 1) problems.push({ kind: 'joinShared', step: nameOf(join) });
  return problems;
}

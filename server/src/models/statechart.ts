import type { Manifest, NameRule } from './manifest.js';
import type { ChartBug, ChartRegion, ChartState, ChartStep, Statechart } from '../shapes/statechart.shared.js';
import { INITIAL, type Broken, type GraphState, type StateGraph, type Vars } from './tlcOutput.js';

export const MAX_REGION_STATES = 60;
const WHOLE = '';
const BEFORE_LAST = -2;
const JOIN = ' › ';

const bare = (value: string) => value.replace(/^"(.*)"$/, '$1');
const fits = (vars: Vars, when: Record<string, string>) => Object.entries(when).every(([name, value]) => bare(vars[name] ?? '') === value);

interface Named { path: string[]; phase: string }
function nameOf(vars: Vars, rules: NameRule[], shows: string[]): Named {
  const rule = rules.find((r) => fits(vars, r.when));
  if (rule) return { path: rule.name, phase: rule.phase ?? '' };
  const names = shows.length ? shows.filter((name) => name in vars) : Object.keys(vars);
  return { path: [names.map((name) => `${name} = ${bare(vars[name] ?? '')}`).join(', ')], phase: '' };
}

export function graphOfTraces(broken: Broken[]): StateGraph {
  const states: GraphState[] = [];
  const steps: StateGraph['steps'] = [];
  broken.forEach((bug, b) => bug.trace.forEach((step, i) => {
    const id = `${b}:${step.n}`;
    states.push({ id, vars: step.vars, initial: step.action === INITIAL });
    const before = bug.trace[i - 1];
    if (before) steps.push({ from: `${b}:${before.n}`, to: id, action: step.action });
  }));
  return { states, steps };
}

interface Projection { region: ChartRegion; idOf: (vars: Vars) => string }
function project(graph: StateGraph, name: string, rules: NameRule[], at: { manifest: Manifest; prefix: string }): Projection {
  const ids = new Map<string, ChartState>();
  const stateOf = (vars: Vars): ChartState => {
    const named = nameOf(vars, rules, at.manifest.shows);
    const key = named.path.join(JOIN);
    const known = ids.get(key);
    if (known) return known;
    const made: ChartState = { id: `${at.prefix}s${ids.size + 1}`, path: named.path, phase: named.phase, start: false, marks: [] };
    ids.set(key, made);
    return made;
  };
  const chartOf = new Map<string, ChartState>();
  for (const state of graph.states) {
    const chart = stateOf(state.vars);
    if (state.initial) chart.start = true;
    chartOf.set(state.id, chart);
  }
  const arrows = new Map<string, ChartStep & { labels: string[] }>();
  for (const step of graph.steps) {
    const from = chartOf.get(step.from);
    const to = chartOf.get(step.to);
    if (!from || !to || from === to) continue;
    const key = `${from.id} ${to.id}`;
    const arrow = arrows.get(key) ?? { from: from.id, to: to.id, label: '', labels: [] };
    const label = at.manifest.steps[step.action] ?? step.action;
    if (label && !arrow.labels.includes(label)) arrow.labels.push(label);
    arrows.set(key, arrow);
  }
  return { region: { name, states: [...ids.values()], steps: [...arrows.values()].map(({ labels, from, to }) => ({ from, to, label: labels.join(' / ') })) }, idOf: (vars) => stateOf(vars).id };
}

function bugOf(broken: Broken, n: number, sentence: string, projections: Projection[]): ChartBug {
  const path: string[] = [];
  for (const step of broken.trace) for (const { idOf } of projections) { const id = idOf(step.vars); if (path.at(-1) !== id && !path.includes(id)) path.push(id); }
  const last = broken.trace.at(-1);
  const before = broken.trace.at(BEFORE_LAST);
  if (!last) return { n, rule: broken.rule, sentence, path };
  const moved = projections.filter(({ idOf }) => !before || idOf(before.vars) !== idOf(last.vars));
  for (const { region, idOf } of moved.length ? moved : projections) region.states.find((s) => s.id === idOf(last.vars))?.marks.push(n);
  return { n, rule: broken.rule, sentence, path };
}

export interface Drawn { graph: StateGraph; whole: boolean; distinct: number; broken: Broken[]; sentence: (broken: Broken) => string }
export function statechart(manifest: Manifest, drawn: Drawn): Statechart | null {
  const regions = manifest.view?.regions ? Object.entries(manifest.view.regions) : [[WHOLE, manifest.view?.states ?? []] as const];
  const projections = regions.map(([name, rules], i) => project(drawn.graph, name, [...rules], { manifest, prefix: `r${i + 1}` }));
  if (!projections.length || projections.some((p) => !p.region.states.length || p.region.states.length > MAX_REGION_STATES)) return null;
  const bugs = drawn.broken.map((broken, i) => bugOf(broken, i + 1, drawn.sentence(broken), projections));
  return { title: manifest.title, regions: projections.map((p) => p.region), phases: manifest.view?.phases ?? {}, bugs, distinct: drawn.distinct, whole: drawn.whole };
}

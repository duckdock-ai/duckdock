import type { Manifest, NameRule } from './manifest.js';
import { STEP_JOIN, type ChartBug, type ChartRegion, type ChartState, type ChartStep, type Statechart } from '../shapes/statechart.shared.js';
import { m } from '../platform/i18n.js';
import { INITIAL, type Broken, type GraphState, type StateGraph, type Vars } from './tlcOutput.js';

export const MAX_REGION_STATES = 60;
const WHOLE = '';
const BEFORE_LAST = -2;
const JOIN = ' › ';
const SHORT_VALUE = 24;
const OPENERS: Record<string, string> = { '{': '}', '<': '>', '[': ']', '(': ')' };
const SEQUENCE = /^<<([\s\S]*)>>$/;
const SET = /^\{([\s\S]*)\}$/;
const RECORD = /^\[([\s\S]*)\]$/;
const ARROWS = /\|->|:>/g;

const bare = (value: string) => value.replace(/^"(.*)"$/, '$1');
const fits = (vars: Vars, when: Record<string, string>) => Object.entries(when).every(([name, value]) => bare(vars[name] ?? '') === value);

function topLevel(inner: string): number {
  if (!inner.trim()) return 0;
  let depth = 0;
  let quoted = false;
  let parts = 1;
  for (const char of inner.replace(ARROWS, ' ')) {
    if (char === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (char in OPENERS) depth += 1;
    else if (Object.values(OPENERS).includes(char)) depth -= 1;
    else if (char === ',' && depth === 0) parts += 1;
  }
  return parts;
}
export function valueSummary(raw: string): string {
  const value = raw.trim();
  const many = SEQUENCE.exec(value)?.[1] ?? SET.exec(value)?.[1];
  if (many !== undefined) { const n = topLevel(many); return n ? m().chartValue.items(n) : m().chartValue.none; }
  const record = RECORD.exec(value)?.[1];
  if (record !== undefined) return m().chartValue.fields(topLevel(record));
  if (value === 'TRUE') return m().chartValue.yes;
  if (value === 'FALSE') return m().chartValue.no;
  const text = bare(value);
  return text.length > SHORT_VALUE ? `${text.slice(0, SHORT_VALUE)}…` : text;
}

interface Named { path: string[]; phase: string }
function nameOf(vars: Vars, rules: NameRule[], shows: string[], start: Vars | undefined): Named {
  const rule = rules.find((r) => fits(vars, r.when));
  if (rule) return { path: rule.name, phase: rule.phase ?? '' };
  const names = shows.length ? shows.filter((name) => name in vars) : Object.keys(vars);
  const changed = start ? names.filter((name) => vars[name] !== start[name]) : [];
  return { path: [(changed.length ? changed : names).map((name) => `${name}: ${valueSummary(vars[name] ?? '')}`).join(', ')], phase: '' };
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
  const start = graph.states.find((state) => state.initial)?.vars;
  const stateOf = (vars: Vars): ChartState => {
    const named = nameOf(vars, rules, at.manifest.shows, start);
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
  return { region: { name, states: [...ids.values()], steps: [...arrows.values()].map(({ labels, from, to }) => ({ from, to, label: labels.join(STEP_JOIN) })) }, idOf: (vars) => stateOf(vars).id };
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

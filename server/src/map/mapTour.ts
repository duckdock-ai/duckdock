import type { MapNodeRow } from '../db.js';
import { m } from '../platform/i18n.js';
import type { MapIndex } from './mapIndex.js';
import { fitList } from './budget.js';
import { TEST_PLACE } from './mapSearch.js';
import { MAP_NODE } from './mapShapes.shared.js';
import { areaTitle, type AreaWords } from '../models/codeMap.shared.js';

const MAX_STEPS = 12;
const MAX_READ = 3;
const MAX_NAMED = 2;
const GOAL_HITS = 20;
const GOAL_SEEDS = 3;
const SEED_SHARE = 0.5;
const ENTRY_SHARE = 0.1;
const MAX_ENTRY_AREAS = 2;
const ENTRY_RATIO = 3;
const MEMBER_MARK = '.';
const ENTRY_FIRST = 1_000_000;
const TOUR_EDGES = new Set(['calls', 'imports', 'inherits', 'implements']);
export const TOUR_SOURCE = { derived: 'derived', model: 'model' } as const;
export const AREA_GOAL = 'area:';
export const ONBOARD = 'onboard';

interface AreaFacts { id: string; files: string[]; units: number; tests: boolean; entries: string[]; calls: Map<string, number>; calledBy: Map<string, number>; weight: number }
export interface TourStep { n: number; title: string; about: string; areas: string[]; read: string[]; lesson: string[] }

const sum = (counts: Map<string, number>) => [...counts.values()].reduce((total, count) => total + count, 0);
const bump = (counts: Map<string, number>, key: string, by: number) => counts.set(key, (counts.get(key) ?? 0) + by);

function areaFactsOf(index: MapIndex): Map<string, AreaFacts> {
  const facts = new Map<string, AreaFacts>();
  const factOf = (node: MapNodeRow) => {
    const known = facts.get(node.area);
    if (known) return known;
    const made: AreaFacts = { id: node.area, files: [], units: 0, tests: true, entries: [], calls: new Map(), calledBy: new Map(), weight: 0 };
    facts.set(node.area, made);
    return made;
  };
  for (const node of index.nodes.values()) {
    const area = factOf(node);
    if (node.kind === MAP_NODE.file) { area.files.push(node.file); if (!TEST_PLACE.test(node.file)) area.tests = false; } else { area.units += 1; if (node.entry) area.entries.push(node.id); }
  }
  for (const edge of index.edges) {
    if (!TOUR_EDGES.has(edge.kind)) continue;
    const from = index.nodes.get(edge.from_id)?.area;
    const to = index.nodes.get(edge.to_id)?.area;
    if (!from || !to || from === to) continue;
    bump(facts.get(from)?.calls ?? new Map(), to, edge.count);
    bump(facts.get(to)?.calledBy ?? new Map(), from, edge.count);
  }
  const tests = new Set([...facts.values()].filter((area) => area.tests).map((area) => area.id));
  for (const area of facts.values()) {
    for (const id of tests) if (!area.tests) { area.calls.delete(id); area.calledBy.delete(id); }
    area.weight = sum(area.calls) + sum(area.calledBy);
  }
  return facts;
}

const heavier = (facts: Map<string, AreaFacts>) => (a: string, b: string) => (facts.get(b)?.weight ?? 0) - (facts.get(a)?.weight ?? 0) || a.localeCompare(b);

function kahnOrder(chosen: string[], facts: Map<string, AreaFacts>): string[] {
  const inside = new Set(chosen);
  const waiting = new Map(chosen.map((id) => [id, [...(facts.get(id)?.calledBy.keys() ?? [])].filter((from) => inside.has(from) && from !== id).length]));
  const order: string[] = [];
  const byWeight = heavier(facts);
  while (waiting.size) {
    const ready = [...waiting].filter(([, count]) => count === 0).map(([id]) => id).sort(byWeight);
    const next = ready[0] ?? [...waiting].sort(([a, ca], [b, cb]) => ca - cb || byWeight(a, b))[0]?.[0];
    if (!next) break;
    order.push(next);
    waiting.delete(next);
    for (const to of facts.get(next)?.calls.keys() ?? []) { const count = waiting.get(to); if (count !== undefined) waiting.set(to, Math.max(count - 1, 0)); }
  }
  return order;
}

function groupsOf(chosen: string[], facts: Map<string, AreaFacts>): string[][] {
  const inside = new Set(chosen);
  const seen = new Set<string>();
  const groups: string[][] = [];
  for (const start of chosen) {
    if (seen.has(start)) continue;
    const group = [start];
    seen.add(start);
    for (let at = 0; at < group.length; at += 1) {
      const area = facts.get(group[at] ?? '');
      for (const next of [...(area?.calls.keys() ?? []), ...(area?.calledBy.keys() ?? [])]) if (inside.has(next) && !seen.has(next)) { seen.add(next); group.push(next); }
    }
    groups.push(group);
  }
  const weightOf = (group: string[]) => group.reduce((total, id) => total + (facts.get(id)?.weight ?? 0), 0);
  return groups.sort((a, b) => weightOf(b) - weightOf(a));
}

export const readingOrder = (chosen: string[], facts: Map<string, AreaFacts>): string[] => groupsOf(chosen, facts).flatMap((group) => kahnOrder(group, facts));

function onboardAreas(facts: Map<string, AreaFacts>): string[] {
  const code = [...facts.values()].filter((area) => !area.tests && area.units > 0);
  const heaviest = Math.max(0, ...code.map((area) => area.weight));
  const leads = (area: AreaFacts) => sum(area.calls) / (sum(area.calledBy) + 1);
  const main = new Set(groupsOf(code.map((area) => area.id), facts)[0] ?? []);
  const entries = code.filter((area) => main.has(area.id) && leads(area) >= ENTRY_RATIO && area.weight >= heaviest * ENTRY_SHARE).sort((a, b) => leads(b) - leads(a)).slice(0, MAX_ENTRY_AREAS).map((area) => area.id);
  const rest = code.map((area) => area.id).filter((id) => !entries.includes(id)).sort(heavier(facts)).slice(0, MAX_STEPS - entries.length);
  return [...entries, ...readingOrder(rest, facts)];
}

function aroundArea(facts: Map<string, AreaFacts>, start: string): string[] {
  const order = [start];
  const byWeight = heavier(facts);
  for (let at = 0; at < order.length && order.length < MAX_STEPS; at += 1) {
    const area = facts.get(order[at] ?? '');
    for (const next of [...(area?.calls.keys() ?? [])].sort(byWeight)) if (!order.includes(next) && order.length < MAX_STEPS) order.push(next);
  }
  const callers = [...(facts.get(start)?.calledBy.keys() ?? [])].filter((id) => !order.includes(id)).sort(byWeight);
  return [...order, ...callers.slice(0, Math.max(MAX_STEPS - order.length, 0))];
}

function goalAreas(index: MapIndex, facts: Map<string, AreaFacts>, goal: string): string[] {
  const weights = new Map<string, number>();
  for (const hit of index.search.search(goal, { limit: GOAL_HITS })) { const area = index.nodes.get(hit.nodeId)?.area; if (area) bump(weights, area, 1 - hit.score); }
  const ranked = [...weights].filter(([id]) => !facts.get(id)?.tests).sort(([, a], [, b]) => b - a);
  const floor = (ranked[0]?.[1] ?? 0) * SEED_SHARE;
  const seeds = ranked.filter(([, weight]) => weight >= floor).map(([id]) => id).slice(0, GOAL_SEEDS);
  const chosen = new Set(seeds);
  for (const seed of seeds) for (const next of [...(facts.get(seed)?.calls.keys() ?? [])].sort(heavier(facts))) if (chosen.size < MAX_STEPS) chosen.add(next);
  return readingOrder([...chosen], facts);
}

function readOf(index: MapIndex, area: AreaFacts): string[] {
  const score = new Map<string, number>();
  for (const id of area.entries) { const node = index.nodes.get(id); if (node && !node.name.includes(MEMBER_MARK)) bump(score, node.file, ENTRY_FIRST); }
  for (const file of area.files) for (const node of index.files.get(file) ?? []) bump(score, file, index.degree.get(node.id) ?? 0);
  const code = area.files.filter((file) => !TEST_PLACE.test(file) && (index.files.get(file) ?? []).some((node) => node.kind === MAP_NODE.symbol));
  return code.sort((a, b) => (score.get(b) ?? 0) - (score.get(a) ?? 0) || a.localeCompare(b)).slice(0, MAX_READ);
}

const named = (counts: Map<string, number>, words: AreaWords) => [...counts].sort(([, a], [, b]) => b - a).slice(0, MAX_NAMED).map(([id]) => areaTitle(id, words));

function stepOf(index: MapIndex, area: AreaFacts, n: number, ask: TourAsk): TourStep {
  const read = readOf(index, area);
  const entry = area.entries.map((id) => index.nodes.get(id)?.name ?? '').find((name) => name && !name.includes(MEMBER_MARK)) ?? '';
  return { n, title: area.id, about: m().mapTourAbout({ files: area.files.length, units: area.units, uses: named(area.calls, ask.words), usedBy: named(area.calledBy, ask.words), entry }), areas: [area.id], read, lesson: read.filter((file) => ask.lessons.has(file)) };
}

export interface TourAsk { goal: string; step: number | undefined; budget: number; lessons: Set<string>; words: AreaWords }
export function derivedTour(index: MapIndex, ask: TourAsk) {
  const facts = areaFactsOf(index);
  const goal = ask.goal.trim();
  const areas = goal === ONBOARD || !goal ? onboardAreas(facts)
    : goal.startsWith(AREA_GOAL) ? (facts.has(goal.slice(AREA_GOAL.length)) ? aroundArea(facts, goal.slice(AREA_GOAL.length)) : [])
    : goalAreas(index, facts, goal);
  const steps = areas.flatMap((id, at) => { const area = facts.get(id); return area ? [stepOf(index, area, at + 1, ask)] : []; });
  const shown = ask.step ? steps.filter((step) => step.n === ask.step) : steps;
  const part = fitList(shown, ask.budget);
  return { source: TOUR_SOURCE.derived, total: steps.length, steps: part.kept, drift: [] as number[], cut: part.cut };
}

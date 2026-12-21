import { areaOf } from './codeMap.shared.js';
import { FINDING, UNIT_KIND, type CodeGraph, type CodeUnit, type CodeUse, type Finding, type FindingKind, type ProjectGraph } from './codeGraph.shared.js';

const MAX_HUBS = 12;
const HUB_FROM = 8;
const MAX_UNUSED = 40;
const MAX_LARGE = 10;
const LARGE_FROM = 60;
const MAX_LOOPS = 40;
const RING_FROM = 3;
const UPSIDE_GAP = 0.4;
const UPSIDE_USED = 10;
const WIDE_FROM = 15;
const MAX_INSIDE = 80;
const MAX_AROUND = 60;
const MAX_VIA = 20;
const MAX_OF_KIND = 300;
export const TEST_FILE = /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[cm]?[jt]sx?$/;
const CALLED = new Set<string>([UNIT_KIND.function, UNIT_KIND.method]);
const JOIN = '\n';

function usersOf(graph: CodeGraph): Map<string, Set<string>> {
  const users = new Map<string, Set<string>>();
  for (const use of graph.uses) users.set(use.to, (users.get(use.to) ?? new Set()).add(use.from));
  return users;
}

type AreaUses = Map<string, CodeUse[]>;
function areaUses(graph: CodeGraph): AreaUses {
  const area = new Map(graph.units.map((unit) => [unit.id, areaOf(unit.file).id]));
  const found: AreaUses = new Map();
  for (const use of graph.uses) {
    const from = area.get(use.from);
    const to = area.get(use.to);
    if (from && to && from !== to) found.set(`${from}${JOIN}${to}`, [...(found.get(`${from}${JOIN}${to}`) ?? []), use]);
  }
  return found;
}
const countsOf = (uses: AreaUses) => new Map([...uses].map(([key, list]) => [key, list.length]));
const viaOf = (uses: AreaUses, from: string, to: string) => (uses.get(`${from}${JOIN}${to}`) ?? []).slice(0, MAX_VIA);
const withVia = (uses: AreaUses) => (finding: Finding): Finding => ({ ...finding, via: viaOf(uses, finding.ids[0] ?? '', finding.ids[1] ?? '') });

function loops(links: Map<string, number>): Finding[] {
  const found: Finding[] = [];
  for (const [key, count] of links) {
    const [from = '', to = ''] = key.split(JOIN);
    const back = links.get(`${to}${JOIN}${from}`);
    if (back === undefined || count > back || (count === back && from > to)) continue;
    found.push({ kind: FINDING.loop, ids: [from, to], count });
  }
  return found.sort((a, b) => a.count - b.count);
}

function knots(links: Map<string, number>): string[][] {
  const next = new Map<string, string[]>();
  for (const key of links.keys()) { const [from = '', to = ''] = key.split(JOIN); next.set(from, [...(next.get(from) ?? []), to]); if (!next.has(to)) next.set(to, []); }
  const order = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const found: string[][] = [];
  const visit = (at: string): void => {
    order.set(at, order.size);
    low.set(at, order.get(at) ?? 0);
    stack.push(at);
    for (const to of next.get(at) ?? []) {
      if (!order.has(to)) { visit(to); low.set(at, Math.min(low.get(at) ?? 0, low.get(to) ?? 0)); }
      else if (stack.includes(to)) low.set(at, Math.min(low.get(at) ?? 0, order.get(to) ?? 0));
    }
    if (low.get(at) !== order.get(at)) return;
    const knot = stack.splice(stack.indexOf(at));
    if (knot.length >= RING_FROM) found.push(knot);
  };
  for (const at of next.keys()) if (!order.has(at)) visit(at);
  return found;
}

function rings(links: Map<string, number>): Finding[] {
  return knots(links).map((knot) => {
    const inside = [...links].filter(([key]) => { const [from = '', to = ''] = key.split(JOIN); return knot.includes(from) && knot.includes(to); }).sort((a, b) => a[1] - b[1]);
    const [from = '', to = ''] = (inside[0]?.[0] ?? '').split(JOIN);
    return { kind: FINDING.ring, ids: [from, to, ...knot.filter((area) => area !== from && area !== to)], count: inside[0]?.[1] ?? 0 };
  });
}

function upsideDown(links: Map<string, number>): Finding[] {
  const out = new Map<string, number>();
  const into = new Map<string, number>();
  for (const [key, uses] of links) { const [from = '', to = ''] = key.split(JOIN); out.set(from, (out.get(from) ?? 0) + uses); into.set(to, (into.get(to) ?? 0) + uses); }
  const shaky = (area: string) => { const leaves = out.get(area) ?? 0; return leaves / Math.max(leaves + (into.get(area) ?? 0), 1); };
  const found: Finding[] = [];
  for (const [key, uses] of links) {
    const [from = '', to = ''] = key.split(JOIN);
    if (shaky(to) - shaky(from) >= UPSIDE_GAP && (into.get(from) ?? 0) >= UPSIDE_USED) found.push({ kind: FINDING.upside, ids: [from, to], count: uses });
  }
  return found.sort((a, b) => b.count - a.count);
}

const linesOf = (unit: CodeUnit) => unit.end - unit.line + 1;

function allFindings(graph: CodeGraph): Record<FindingKind, Finding[]> {
  const users = usersOf(graph);
  const testFile = new Map(graph.units.map((unit) => [unit.id, TEST_FILE.test(unit.file)]));
  const used = (unit: CodeUnit) => users.get(unit.id)?.size ?? 0;
  const usedOutsideTests = (unit: CodeUnit) => [...users.get(unit.id) ?? []].filter((user) => !testFile.get(user)).length;
  const reach = new Map<string, number>();
  for (const use of graph.uses) reach.set(use.from, (reach.get(use.from) ?? 0) + 1);
  const needs = (unit: CodeUnit) => reach.get(unit.id) ?? 0;
  const called = graph.units.filter((unit) => CALLED.has(unit.kind));
  const uses = areaUses(graph);
  const links = countsOf(uses);
  return {
    loop: loops(links).map(withVia(uses)),
    ring: rings(links).map(withVia(uses)),
    upside: upsideDown(links).map(withVia(uses)),
    hub: graph.units.filter((unit) => used(unit) >= HUB_FROM && unit.kind !== UNIT_KIND.value).sort((a, b) => used(b) - used(a)).map((unit) => ({ kind: FINDING.hub, ids: [unit.id], count: used(unit) })),
    wide: called.filter((unit) => needs(unit) >= WIDE_FROM).sort((a, b) => needs(b) - needs(a)).map((unit) => ({ kind: FINDING.wide, ids: [unit.id], count: needs(unit) })),
    unused: called.filter((unit) => !unit.entry && !testFile.get(unit.id) && usedOutsideTests(unit) === 0).map((unit) => ({ kind: FINDING.unused, ids: [unit.id], count: linesOf(unit), ...(used(unit) > 0 ? { tested: true } : {}) })),
    large: called.filter((unit) => linesOf(unit) >= LARGE_FROM).sort((a, b) => linesOf(b) - linesOf(a)).map((unit) => ({ kind: FINDING.large, ids: [unit.id], count: linesOf(unit) })),
  };
}

export function projectGraph(graph: CodeGraph): ProjectGraph {
  const all = allFindings(graph);
  const most: Record<FindingKind, number> = { loop: MAX_LOOPS, ring: MAX_LOOPS, upside: MAX_LARGE, hub: MAX_HUBS, wide: MAX_LARGE, unused: MAX_UNUSED, large: MAX_LARGE };
  const kinds = Object.values(FINDING);
  const hidden = { ...most };
  for (const kind of kinds) hidden[kind] = Math.max(all[kind].length - most[kind], 0);
  return { ...graph, findings: kinds.flatMap((kind) => all[kind].slice(0, most[kind])), hidden };
}

export function findingsOf(graph: CodeGraph, kind: FindingKind) {
  const found = allFindings(graph)[kind];
  return { kind, total: found.length, findings: found.slice(0, MAX_OF_KIND) };
}

export function codeOverview(graph: ProjectGraph) {
  const areas = new Map<string, { id: string; files: Set<string>; declarations: number }>();
  for (const unit of graph.units) {
    const id = areaOf(unit.file).id;
    const area = areas.get(id) ?? { id, files: new Set<string>(), declarations: 0 };
    area.files.add(unit.file);
    area.declarations += 1;
    areas.set(id, area);
  }
  return {
    analysed: graph.analysed,
    languages_not_read: graph.missing,
    areas: [...areas.values()].map((area) => ({ id: area.id, files: area.files.size, declarations: area.declarations })),
    uses_between_areas: [...countsOf(areaUses(graph))].map(([key, uses]) => { const [from = '', to = ''] = key.split(JOIN); return { from, to, uses }; }),
    findings: graph.findings,
    findings_not_listed: graph.hidden,
  };
}

export function codeAbout(graph: CodeGraph, about: string) {
  const within = (unit: CodeUnit) => unit.id === about || unit.file === about || unit.file.startsWith(`${about}/`) || areaOf(unit.file).id === about;
  const inside = graph.units.filter(within);
  const own = new Set(inside.map((unit) => unit.id));
  const usedBy = [...new Set(graph.uses.filter((use) => own.has(use.to) && !own.has(use.from)).map((use) => use.from))];
  const uses = [...new Set(graph.uses.filter((use) => own.has(use.from) && !own.has(use.to)).map((use) => use.to))];
  return {
    found: inside.length,
    inside: inside.slice(0, MAX_INSIDE).map((unit) => ({ id: unit.id, kind: unit.kind, lines: `${unit.line}-${unit.end}` })),
    used_by: usedBy.slice(0, MAX_AROUND),
    used_by_total: usedBy.length,
    uses: uses.slice(0, MAX_AROUND),
    uses_total: uses.length,
  };
}

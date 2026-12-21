import type { MapNodeRow } from '../db.js';
import { areaOf } from '../models/codeMap.shared.js';
import { codeOverview } from '../models/projectGraph.js';
import type { ProjectGraph } from '../models/codeGraph.shared.js';
import type { MapIndex } from './mapIndex.js';
import { estimateTokens, fitList } from './budget.js';
import { headOf, TEST_PLACE, whereOf } from './mapSearch.js';
import { MAP_NODE } from './mapShapes.shared.js';

const MAX_FILES = 15;
const MAX_ENTRIES = 5;
const MAX_LINKS = 40;
const MAX_SAMPLES = 3;
const MAX_TESTS = 10;
const SHARES = 4;

export function areaIdOf(index: MapIndex, asked: string): string | null {
  const trimmed = asked.replace(/\/$/, '');
  const known = new Set([...index.nodes.values()].map((node) => node.area));
  if (known.has(trimmed)) return trimmed;
  const node = index.nodes.get(trimmed) ?? index.nodes.get(`file:${trimmed}`);
  if (node) return node.area;
  const inside = [...index.files.keys()].find((file) => file.startsWith(`${trimmed}/`));
  return inside ? areaOf(inside).id : null;
}

export function areasOverview(graph: ProjectGraph, budget: number) {
  const overview = codeOverview(graph);
  const links = overview.uses_between_areas.sort((a, b) => b.uses - a.uses);
  const areas = fitList(overview.areas.sort((a, b) => b.declarations - a.declarations), budget / 2);
  const linkPart = fitList(links.slice(0, MAX_LINKS), budget / SHARES);
  const findings = fitList(overview.findings, budget / SHARES);
  return {
    analysed: overview.analysed, languages_not_read: overview.languages_not_read,
    areas: areas.kept, links: linkPart.kept, findings: findings.kept, findings_not_listed: overview.findings_not_listed,
    cut: areas.cut + linkPart.cut + findings.cut + Math.max(links.length - MAX_LINKS, 0),
  };
}

interface Crossing { area: string; count: number; sample: string[] }
function crossings(index: MapIndex, own: Set<string>, outward: boolean): Crossing[] {
  const by = new Map<string, Crossing>();
  for (const edge of index.incidentEdges(own)) {
    if (edge.kind !== 'calls') continue;
    const [inner, outer] = outward ? [edge.from_id, edge.to_id] : [edge.to_id, edge.from_id];
    if (!own.has(inner) || own.has(outer)) continue;
    const area = index.nodes.get(outer)?.area ?? '';
    const crossing = by.get(area) ?? { area, count: 0, sample: [] };
    crossing.count += 1;
    if (crossing.sample.length < MAX_SAMPLES) crossing.sample.push(`${edge.from_id} → ${edge.to_id}`);
    by.set(area, crossing);
  }
  return [...by.values()].sort((a, b) => b.count - a.count);
}

export function areaCard(index: MapIndex, graph: ProjectGraph, at: { area: string; depth: number; budget: number }) {
  const nodes = [...index.nodes.values()].filter((node) => node.area === at.area);
  const symbols = nodes.filter((node) => node.kind === MAP_NODE.symbol);
  const counts = new Map<string, number>();
  for (const node of symbols) counts.set(node.file, (counts.get(node.file) ?? 0) + 1);
  const files = nodes.filter((node) => node.kind === MAP_NODE.file).map((node) => ({ path: node.file, units: counts.get(node.file) ?? 0 })).sort((a, b) => b.units - a.units);
  const entries = symbols.filter((node: MapNodeRow) => node.entry).slice(0, MAX_ENTRIES).map((node) => ({ id: node.id, where: whereOf(node), head: headOf(node) }));
  const own = new Set(symbols.map((node) => node.id));
  const incoming = at.depth > 0 ? crossings(index, own, false) : [];
  const outgoing = at.depth > 0 ? crossings(index, own, true) : [];
  const tests = [...new Set(index.incidentEdges(own).filter((edge) => own.has(edge.to_id)).map((edge) => index.nodes.get(edge.from_id)?.file ?? '').filter((file) => TEST_PLACE.test(file)))].slice(0, MAX_TESTS);
  const findings = graph.findings.filter((finding) => finding.ids.some((id) => id === at.area || own.has(id)));
  const fixed = { id: at.area, files_total: files.length, units: symbols.length, entries, tests };
  const room = Math.max(at.budget - estimateTokens(JSON.stringify(fixed)), 0) / SHARES;
  const filePart = fitList(files.slice(0, MAX_FILES), room);
  const inPart = fitList(incoming, room);
  const outPart = fitList(outgoing, room);
  const findingPart = fitList(findings, room);
  return { ...fixed, files: filePart.kept, in: inPart.kept, out: outPart.kept, findings: findingPart.kept, cut: filePart.cut + Math.max(files.length - MAX_FILES, 0) + inPart.cut + outPart.cut + findingPart.cut };
}

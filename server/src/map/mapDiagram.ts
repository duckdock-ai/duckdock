import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import type { MapNodeRow } from '../db.js';
import { applyOps, EMPTY_DIAGRAM, TONES, type Diagram, type DiagramOp, type Tone, type Weight } from '../knowledge/diagram.shared.js';
import { areaTitle, WHOLE, type AreaWords } from '../models/codeMap.shared.js';
import type { MapIndex } from './mapIndex.js';
import { TEST_PLACE } from './mapSearch.js';
import { MAP_NODE } from './mapShapes.shared.js';

export const DIAGRAM_KIND = { areas: 'areas', groups: 'groups', area: 'area', flow: 'flow' } as const;
export type DiagramKind = (typeof DIAGRAM_KIND)[keyof typeof DIAGRAM_KIND];
const MAX_AREAS = 24;
const MAX_FILES = 60;
const MAX_LINKS = 60;
const MAX_FLOWS = 8;
const FLOW = { steps: 12, depth: 6 } as const;
const SLUG_CHARS = 10;
const FLOW_EDGE = 'calls';
const DRAWN_EDGES = new Set(['calls', 'imports', 'inherits', 'implements']);
const OUTSIDE: Tone = 'purple';
const NOTE_ID = 'about';
const HEAVY_SHARE = 0.5;
const MIDDLE_SHARE = 0.15;
const HEAVY: Weight = 3;
const MIDDLE: Weight = 2;
const LIGHT: Weight = 1;

export const slugOf = (id: string, letter: string): string => `${letter}${createHash('sha1').update(id).digest('hex').slice(0, SLUG_CHARS)}`;
const toneOf = (at: number): Tone => TONES[at % TONES.length] ?? 'blue';
const bump = (counts: Map<string, number>, key: string, by: number) => counts.set(key, (counts.get(key) ?? 0) + by);
const groupTitle = (group: string, words: AreaWords) => (group === WHOLE ? words.project : group);
const groupOf = (area: string) => area.slice(0, Math.max(area.lastIndexOf('/'), 0)) || area;

export interface DiagramWords { area: AreaWords; note: string; uses: (n: number) => string; outside: string }

const weightOf = (count: number, strongest: number): Weight => (count >= strongest * HEAVY_SHARE ? HEAVY : count >= strongest * MIDDLE_SHARE ? MIDDLE : LIGHT);
function linkOps(counts: Map<string, number>, slug: (id: string) => string, words: DiagramWords): DiagramOp[] {
  const kept = [...counts].sort(([, a], [, b]) => b - a).slice(0, MAX_LINKS);
  const strongest = kept[0]?.[1] ?? 1;
  return kept.map(([key, count]) => {
    const [from = '', to = ''] = key.split('\n');
    return { op: 'link' as const, from: slug(from), to: slug(to), label: words.uses(count), weight: weightOf(count, strongest) };
  });
}

function crossings(index: MapIndex, place: (node: MapNodeRow) => string | null): Map<string, number> {
  const counts = new Map<string, number>();
  for (const edge of index.edges) {
    if (!DRAWN_EDGES.has(edge.kind)) continue;
    const from = index.nodes.get(edge.from_id);
    const to = index.nodes.get(edge.to_id);
    const a = from ? place(from) : null;
    const b = to ? place(to) : null;
    if (a && b && a !== b) bump(counts, `${a}\n${b}`, edge.count);
  }
  return counts;
}

const codeArea = (node: MapNodeRow) => (TEST_PLACE.test(node.file) ? null : node.area);
const withNote = (words: DiagramWords): DiagramOp[] => [{ op: 'add', kind: 'note', id: NOTE_ID, title: words.note }];

export function areasDiagram(index: MapIndex, words: DiagramWords): Diagram {
  const links = crossings(index, codeArea);
  const weight = new Map<string, number>();
  for (const [key, count] of links) for (const area of key.split('\n')) bump(weight, area, count);
  const areas = [...weight.keys()].sort((a, b) => (weight.get(b) ?? 0) - (weight.get(a) ?? 0)).slice(0, MAX_AREAS);
  const kept = new Set(areas);
  const groups = [...new Set(areas.map(groupOf))].sort();
  const ops: DiagramOp[] = [...withNote(words), ...groups.map((group): DiagramOp => ({ op: 'add', kind: 'group', id: slugOf(group, 'g'), title: groupTitle(group, words.area) }))];
  for (const area of areas) ops.push({ op: 'add', kind: 'block', id: slugOf(area, 'a'), title: areaTitle(area, words.area), tone: toneOf(groups.indexOf(groupOf(area))), group: slugOf(groupOf(area), 'g') });
  const shown = new Map([...links].filter(([key]) => key.split('\n').every((area) => kept.has(area))));
  return applyOps(EMPTY_DIAGRAM, [...ops, ...linkOps(shown, (id) => slugOf(id, 'a'), words)]);
}

export function groupsDiagram(index: MapIndex, words: DiagramWords): Diagram {
  const links = crossings(index, (node) => { const area = codeArea(node); return area ? groupOf(area) : null; });
  const groups = [...new Set([...links.keys()].flatMap((key) => key.split('\n')))].sort();
  const ops: DiagramOp[] = [...withNote(words), ...groups.map((group, at): DiagramOp => ({ op: 'add', kind: 'block', id: slugOf(group, 'g'), title: groupTitle(group, words.area), tone: toneOf(at) }))];
  return applyOps(EMPTY_DIAGRAM, [...ops, ...linkOps(links, (id) => slugOf(id, 'g'), words)]);
}

export function areaDiagram(index: MapIndex, area: string, words: DiagramWords): Diagram {
  const files = [...index.nodes.values()].filter((node) => node.area === area && node.kind === MAP_NODE.file && !TEST_PLACE.test(node.file));
  const degree = (file: string) => (index.files.get(file) ?? []).reduce((total, node) => total + (index.degree.get(node.id) ?? 0), 0);
  const shown = new Set(files.map((node) => node.file).sort((a, b) => degree(b) - degree(a)).slice(0, MAX_FILES));
  const place = (node: MapNodeRow) => (shown.has(node.file) ? node.file : node.area !== area && !TEST_PLACE.test(node.file) ? node.area : null);
  const links = new Map([...crossings(index, place)].filter(([key]) => key.split('\n').some((end) => shown.has(end))));
  const outside = [...new Set([...links.keys()].flatMap((key) => key.split('\n')).filter((end) => !shown.has(end)))].sort();
  const slug = (id: string) => slugOf(id, shown.has(id) ? 'f' : 'a');
  const ops: DiagramOp[] = [
    ...withNote(words),
    ...[...shown].sort().map((file): DiagramOp => ({ op: 'add', kind: 'block', id: slug(file), title: posix.basename(file) })),
    ...outside.map((other): DiagramOp => ({ op: 'add', kind: 'block', id: slug(other), title: `${words.outside} ${areaTitle(other, words.area)}`, tone: OUTSIDE, shape: 'round' })),
  ];
  return applyOps(EMPTY_DIAGRAM, [...ops, ...linkOps(links, slug, words)]);
}

function flowSteps(index: MapIndex, entry: string): { steps: string[]; links: [string, string][] } {
  const steps = [entry];
  const links: [string, string][] = [];
  const depth = new Map([[entry, 0]]);
  for (let at = 0; at < steps.length && steps.length < FLOW.steps; at += 1) {
    const from = steps[at] ?? '';
    if ((depth.get(from) ?? 0) >= FLOW.depth) continue;
    const next = index.incidentEdges([from]).filter((edge) => edge.kind === FLOW_EDGE && edge.from_id === from && edge.to_id !== from).map((edge) => edge.to_id).sort((a, b) => (index.degree.get(b) ?? 0) - (index.degree.get(a) ?? 0));
    for (const to of next) {
      if (steps.length >= FLOW.steps) break;
      if (!depth.has(to)) { depth.set(to, (depth.get(from) ?? 0) + 1); steps.push(to); }
      links.push([from, to]);
    }
  }
  return { steps, links: links.filter(([, to]) => depth.has(to)) };
}

export function flowDiagram(index: MapIndex, entry: string, words: DiagramWords): Diagram {
  const { steps, links } = flowSteps(index, entry);
  const areas = [...new Set(steps.map((id) => index.nodes.get(id)?.area ?? ''))].filter(Boolean).sort();
  const ops: DiagramOp[] = [...withNote(words), ...areas.map((area): DiagramOp => ({ op: 'add', kind: 'group', id: slugOf(area, 'a'), title: areaTitle(area, words.area) }))];
  steps.forEach((id, at) => { const node = index.nodes.get(id); if (node) ops.push({ op: 'add', kind: 'block', id: slugOf(id, 'd'), title: `${at + 1}. ${node.name}`, tone: id === entry ? 'teal' : toneOf(areas.indexOf(node.area)), group: slugOf(node.area, 'a') }); });
  for (const [from, to] of links) ops.push({ op: 'link', from: slugOf(from, 'd'), to: slugOf(to, 'd'), label: FLOW_EDGE });
  return applyOps(EMPTY_DIAGRAM, ops);
}

const MEMBER_MARK = '.';
export function flowsOf(index: MapIndex): { id: string; name: string; area: string; steps: number }[] {
  const called = new Set(index.edges.filter((edge) => edge.kind === FLOW_EDGE && !TEST_PLACE.test(index.nodes.get(edge.from_id)?.file ?? '')).map((edge) => edge.to_id));
  const entries = [...index.nodes.values()].filter((node) => node.kind === MAP_NODE.symbol && !called.has(node.id) && !node.name.includes(MEMBER_MARK) && !TEST_PLACE.test(node.file));
  return entries.map((node) => ({ id: node.id, name: node.name, area: node.area, steps: flowSteps(index, node.id).steps.length }))
    .filter((flow) => flow.steps > 1).sort((a, b) => b.steps - a.steps || a.id.localeCompare(b.id)).slice(0, MAX_FLOWS);
}

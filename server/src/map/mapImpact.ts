import { posix } from 'node:path';
import type { MapNodeRow } from '../db.js';
import type { MapIndex } from './mapIndex.js';
import { fitList } from './budget.js';
import { reach } from './mapPath.js';
import { TEST_PLACE, whereOf } from './mapSearch.js';
import { MAP_NODE } from './mapShapes.shared.js';

const IMPACT_EDGES = new Set(['calls', 'imports', 'inherits', 'implements']);
const MAX_SAMPLES = 3;
const SHARES = 3;

export interface ImpactAsk { targets: MapNodeRow[]; depth: number; tests: boolean; budget: number; missing: string[]; ids?: boolean }
const MAX_IDS = 5000;
interface AreaTouch { id: string; files: Set<string>; units: number; min_dist: number; sample: string[] }

function dependentsOf(index: MapIndex, targets: MapNodeRow[], depth: number): Map<string, number> {
  const found = new Map<string, number>();
  const own = new Set(targets.flatMap((target) => [target.id, ...(target.kind === MAP_NODE.file ? (index.files.get(target.file) ?? []).map((node) => node.id) : [])]));
  for (const id of own) {
    for (const [other, distance] of reach(index, id, { via: IMPACT_EDGES, directed: true, maxHops: depth }, true)) {
      if (own.has(other)) continue;
      found.set(other, Math.min(found.get(other) ?? distance, distance));
    }
  }
  return found;
}

function areasOf(index: MapIndex, dependents: Map<string, number>): AreaTouch[] {
  const areas = new Map<string, AreaTouch>();
  for (const [id, distance] of dependents) {
    const node = index.nodes.get(id);
    if (!node || TEST_PLACE.test(node.file)) continue;
    const area = areas.get(node.area) ?? { id: node.area, files: new Set<string>(), units: 0, min_dist: distance, sample: [] };
    area.files.add(node.file);
    if (node.kind === MAP_NODE.symbol) area.units += 1;
    area.min_dist = Math.min(area.min_dist, distance);
    if (area.sample.length < MAX_SAMPLES && node.kind === MAP_NODE.symbol) area.sample.push(whereOf(node));
    areas.set(node.area, area);
  }
  return [...areas.values()].sort((a, b) => a.min_dist - b.min_dist || b.units - a.units);
}

export function impactOf(index: MapIndex, ask: ImpactAsk) {
  const dependents = dependentsOf(index, ask.targets, ask.depth);
  const areas = areasOf(index, dependents);
  const testFiles = [...new Set([...dependents.keys()].map((id) => index.nodes.get(id)?.file ?? '').filter((file) => TEST_PLACE.test(file)))].sort();
  const targetAreas = new Set(ask.targets.map((target) => target.area));
  const room = ask.budget / SHARES;
  const areaPart = fitList(areas.map((area) => ({ ...area, files: area.files.size })), room);
  const testPart = fitList(ask.tests ? testFiles : [], room);
  const checkPart = fitList(areas.filter((area) => !targetAreas.has(area.id)).map((area) => area.id), room);
  return {
    targets: ask.targets.map((target) => ({ id: target.id, where: whereOf(target) })),
    touches: { areas: areaPart.kept, files_total: new Set([...dependents.keys()].map((id) => index.nodes.get(id)?.file ?? '')).size, units_total: [...dependents.keys()].filter((id) => index.nodes.get(id)?.kind === MAP_NODE.symbol).length },
    tests: testPart.kept,
    write_scope_hint: [...new Set(ask.targets.map((target) => posix.dirname(target.file)))].sort(),
    check_also: checkPart.kept,
    unseen: { languages: ask.missing, note: 'uses through a string, a dynamic import or another language are not seen' },
    cut: areaPart.cut + testPart.cut + checkPart.cut,
    ...(ask.ids ? { ids: [...dependents.keys()].slice(0, MAX_IDS) } : {}),
  };
}

import type { MapIndex } from './mapIndex.js';
import { reach } from './mapPath.js';
import { TEST_PLACE } from './mapSearch.js';

const REACH_EDGES = new Set(['calls', 'inherits', 'implements']);
const TEST_DEPTH = 2;

export interface AreaReach { id: string; changed: number; dependents_outside: number; untested: number }

export function changeReach(index: MapIndex, changed: string[]): AreaReach[] {
  const own = new Set(changed);
  const areas = new Map<string, AreaReach>();
  for (const id of changed) {
    const node = index.nodes.get(id);
    if (!node) continue;
    const area = areas.get(node.area) ?? { id: node.area, changed: 0, dependents_outside: 0, untested: 0 };
    area.changed += 1;
    const back = reach(index, id, { via: REACH_EDGES, directed: true, maxHops: TEST_DEPTH }, true);
    const users = [...back.keys()].filter((other) => other !== id);
    area.dependents_outside += users.filter((other) => !own.has(other) && (back.get(other) ?? 0) === 1).length;
    if (!users.some((other) => TEST_PLACE.test(index.nodes.get(other)?.file ?? ''))) area.untested += 1;
    areas.set(node.area, area);
  }
  return [...areas.values()].sort((a, b) => b.changed - a.changed);
}

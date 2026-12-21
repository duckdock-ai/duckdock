import type { MapEdgeRow } from '../db.js';
import type { EdgeType } from './mapTypes.shared.js';
import type { MapIndex } from './mapIndex.js';
import { whereOf } from './mapSearch.js';

export const PATH_EDGES: EdgeType[] = ['calls', 'imports', 'inherits', 'implements'];

export interface PathAsk { from: string; to: string; via: Set<string>; directed: boolean; maxHops: number }
interface Step { id: string; edge: MapEdgeRow | null }

function nextSteps(index: MapIndex, at: string, ask: Pick<PathAsk, 'via' | 'directed'>): Step[] {
  return index.incidentEdges([at]).flatMap((edge) => {
    if (!ask.via.has(edge.kind)) return [];
    if (edge.from_id === at) return [{ id: edge.to_id, edge }];
    return !ask.directed && edge.to_id === at ? [{ id: edge.from_id, edge }] : [];
  });
}

export function shortestPath(index: MapIndex, ask: PathAsk): Step[] | null {
  const queue: Step[][] = [[{ id: ask.from, edge: null }]];
  const visited = new Set([ask.from]);
  for (let at = 0; at < queue.length; at++) {
    const path = queue[at] ?? [];
    const last = path[path.length - 1];
    if (!last) continue;
    if (last.id === ask.to) return path;
    if (path.length > ask.maxHops) continue;
    for (const step of nextSteps(index, last.id, ask)) {
      if (visited.has(step.id)) continue;
      visited.add(step.id);
      queue.push([...path, step]);
    }
  }
  return null;
}

export function reach(index: MapIndex, from: string, ask: Pick<PathAsk, 'via' | 'directed' | 'maxHops'>, backward = false): Map<string, number> {
  const distance = new Map([[from, 0]]);
  let front = [from];
  for (let hop = 1; hop <= ask.maxHops && front.length; hop++) {
    const next: string[] = [];
    for (const id of front) {
      for (const edge of index.incidentEdges([id])) {
        if (!ask.via.has(edge.kind)) continue;
        const other = backward ? (edge.to_id === id ? edge.from_id : null) : edge.from_id === id ? edge.to_id : ask.directed ? null : edge.from_id;
        if (other === null || distance.has(other)) continue;
        distance.set(other, hop);
        next.push(other);
      }
    }
    front = next;
  }
  return distance;
}

export function pathAnswer(index: MapIndex, ask: PathAsk) {
  const found = shortestPath(index, ask);
  if (found) return { found: true as const, hops: found.map((step) => { const node = index.nodes.get(step.id); return { id: step.id, where: node ? whereOf(node) : '', ...(step.edge ? { edge: step.edge.kind, conf: step.edge.conf } : {}) }; }) };
  const loose = ask.directed ? shortestPath(index, { ...ask, directed: false }) : null;
  const fromReach = reach(index, ask.from, ask);
  const toReach = reach(index, ask.to, ask, true);
  const fromArea = index.nodes.get(ask.from)?.area ?? '';
  const toArea = index.nodes.get(ask.to)?.area ?? '';
  return {
    found: false as const,
    none: {
      reach_from: fromReach.size - 1,
      reach_to: toReach.size - 1,
      same_area: fromArea !== '' && fromArea === toArea,
      ...(loose ? { found_ignoring_direction: loose.length - 1 } : {}),
    },
  };
}

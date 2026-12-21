import { mapEdgesOf, mapNodesOf, mapStateOf, type MapEdgeRow, type MapNodeRow } from '../db.js';
import { cache } from '../platform/cache.js';
import { createSearchEngine, type SearchEngine } from './search.js';
import { CONF, FILE_ID_PREFIX, MAP_NODE } from './mapShapes.shared.js';

const MAX_KEPT_INDEXES = 8;

const containsEdges = (nodes: MapNodeRow[]): MapEdgeRow[] => nodes.filter((node) => node.kind === MAP_NODE.symbol).map((node) => ({ project_id: node.project_id, from_id: `${FILE_ID_PREFIX}${node.file}`, to_id: node.id, kind: 'contains', conf: CONF.extracted, count: 1, file: node.file }));

export interface MapIndex {
  nodes: Map<string, MapNodeRow>;
  files: Map<string, MapNodeRow[]>;
  names: Map<string, MapNodeRow[]>;
  degree: Map<string, number>;
  edges: MapEdgeRow[];
  incidentEdges: (ids: Iterable<string>) => MapEdgeRow[];
  search: SearchEngine;
}

function append<T>(map: Map<string, T[]>, key: string, value: T): void {
  const values = map.get(key);
  if (values) values.push(value); else map.set(key, [value]);
}

export function buildMapIndex(nodeRows: MapNodeRow[], stored: MapEdgeRow[]): MapIndex {
  const edges = [...stored, ...containsEdges(nodeRows)];
  const nodes = new Map<string, MapNodeRow>();
  const files = new Map<string, MapNodeRow[]>();
  const names = new Map<string, MapNodeRow[]>();
  const degree = new Map<string, number>();
  const adjacency = new Map<string, number[]>();
  for (const node of nodeRows) { nodes.set(node.id, node); append(files, node.file, node); append(names, node.name, node); }
  edges.forEach((edge, ordinal) => {
    append(adjacency, edge.from_id, ordinal);
    if (edge.to_id !== edge.from_id) append(adjacency, edge.to_id, ordinal);
    degree.set(edge.from_id, (degree.get(edge.from_id) ?? 0) + 1);
    degree.set(edge.to_id, (degree.get(edge.to_id) ?? 0) + 1);
  });
  const incidentEdges = (ids: Iterable<string>): MapEdgeRow[] => {
    const ordinals = new Set<number>();
    for (const id of ids) for (const ordinal of adjacency.get(id) ?? []) ordinals.add(ordinal);
    return [...ordinals].sort((a, b) => a - b).flatMap((ordinal) => { const edge = edges[ordinal]; return edge ? [edge] : []; });
  };
  const search = createSearchEngine(nodeRows.map((node) => ({ id: node.id, kind: node.kind === MAP_NODE.file ? MAP_NODE.file : node.sub, name: node.name, filePath: node.file, summary: '', head: node.head, words: node.words })));
  return { nodes, files, names, degree, edges, incidentEdges, search };
}

const indexes = cache<MapIndex>({ name: 'map.indexes', maxEntries: MAX_KEPT_INDEXES });

export function mapIndexOf(projectId: string): Promise<MapIndex> {
  const state = mapStateOf(projectId);
  return indexes.load(`${projectId}\n${state?.head ?? ''}\n${state?.built_at ?? 0}`, () => Promise.resolve(buildMapIndex(mapNodesOf(projectId), mapEdgesOf(projectId))));
}

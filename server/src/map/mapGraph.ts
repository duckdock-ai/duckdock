import { mapEdgesOf, mapNodesOf, mapStateOf, type MapNodeRow, type MapStateRow, type Project } from '../db.js';
import { cache } from '../platform/cache.js';
import { projectGraph } from '../models/projectGraph.js';
import type { CodeGraph, CodeUnit, ProjectGraph, UnitKind } from '../models/codeGraph.shared.js';
import { UNIT_KIND } from '../models/codeGraph.shared.js';
import { missingOf, unreadOf } from './mapBuild.js';
import { mapReady } from './mapQueue.js';
import { mapFreshness, type MapFreshness } from './staleness.js';
import { MAP_NODE, MAP_STATUS } from './mapShapes.shared.js';

const MAX_KEPT_GRAPHS = 12;
const SHOWN_UNREAD = 20;
const SHORT_HEAD = 12;
const graphs = cache<ProjectGraph>({ name: 'map.project-graphs', maxEntries: MAX_KEPT_GRAPHS });

const unitKinds = new Set<string>(Object.values(UNIT_KIND));
const isUnitKind = (kind: string): kind is UnitKind => unitKinds.has(kind);
const unitOf = (node: MapNodeRow & { sub: UnitKind }): CodeUnit => ({ id: node.id, file: node.file, name: node.name, kind: node.sub, line: node.line, end: node.end, head: node.head, entry: node.entry });

export function storedGraph(projectId: string): CodeGraph {
  const units = mapNodesOf(projectId).flatMap((node) => (node.kind === MAP_NODE.symbol && isUnitKind(node.sub) ? [unitOf({ ...node, sub: node.sub })] : []));
  const uses = mapEdgesOf(projectId).filter((edge) => edge.kind === 'calls').map((edge) => ({ from: edge.from_id, to: edge.to_id }));
  const state = mapStateOf(projectId);
  return { units, uses, analysed: units.length > 0, missing: missingOf(state?.missing ?? '') };
}

export async function storedProjectGraph(projectId: string): Promise<ProjectGraph> {
  await mapReady(projectId);
  const state = mapStateOf(projectId);
  return graphs.load(`${projectId}\n${state?.head ?? ''}\n${state?.built_at ?? 0}`, () => Promise.resolve(projectGraph(storedGraph(projectId))));
}

const freshnessText = (fresh: MapFreshness): string => (fresh.status === 'stale' ? fresh.relation : fresh.status === 'unknown' ? `unknown: ${fresh.reason}` : fresh.status);
const EMPTY_STATE: Omit<MapStateRow, 'project_id'> = { head: '', built_at: 0, status: MAP_STATUS.empty, pass: '', reason: '', stage: '', done: 0, of: 0, took_ms: 0, last_error: '', files: 0, unread: '[]', missing: '[]', schema_version: 0, grammar: '' };

export async function mapStatusOf(project: Project) {
  const state = mapStateOf(project.id) ?? EMPTY_STATE;
  const unread = unreadOf(state.unread);
  const fresh = await mapFreshness(project.repo_path, project.base_branch, state.head);
  const behind = fresh.status === 'stale' ? fresh.commitsBehind : 0;
  const files = mapNodesOf(project.id).filter((node) => node.kind === MAP_NODE.file);
  return {
    stamp: { head: state.head.slice(0, SHORT_HEAD), behind, freshness: freshnessText(fresh), state: state.status },
    state: state.status,
    head: state.head,
    behind,
    pass: state.pass,
    reason: state.reason,
    took_ms: state.took_ms,
    files: state.files,
    areas: new Set(files.map((node) => node.area)).size,
    unread: unread.slice(0, SHOWN_UNREAD),
    unread_total: unread.length,
    missing: missingOf(state.missing),
    building: state.stage ? { stage: state.stage, done: state.done, of: state.of } : null,
    last_error: state.last_error,
  };
}

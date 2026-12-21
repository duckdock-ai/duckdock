import type { MapEdgeRow, MapNodeRow } from '../db.js';
import { git } from '../platform/git.js';
import { TEST_FILE } from '../models/projectGraph.js';
import type { MapIndex } from './mapIndex.js';
import { estimateTokens, fitList } from './budget.js';
import { headOf, whereOf } from './mapSearch.js';
import { FILE_ID_PREFIX, MAP_NODE } from './mapShapes.shared.js';

const MAX_ALTERNATIVES = 8;
const MAX_LINKS = 15;
const LIST_SHARES = 3;
const NAME_JOIN = '#';
const COLON = ':';
const FIELD = '\u001f';
const MS_PER_SECOND = 1000;
const CHILD_EDGES = new Set(['contains', 'contains_flow', 'flow_step']);

export function resolveNode(index: MapIndex, asked: string): MapNodeRow | null {
  const direct = index.nodes.get(asked) ?? index.nodes.get(`${FILE_ID_PREFIX}${asked}`);
  if (direct) return direct;
  const colon = asked.lastIndexOf(COLON);
  if (colon > 0 && !asked.includes('://')) {
    const symbols = (index.files.get(asked.slice(0, colon)) ?? []).filter((node) => node.name === asked.slice(colon + 1));
    if (symbols.length === 1) return symbols[0] ?? null;
  }
  const atPath = index.files.get(asked) ?? [];
  const files = atPath.filter((node) => node.kind === MAP_NODE.file);
  if (files.length === 1) return files[0] ?? null;
  const named = index.names.get(asked) ?? [];
  return named.length === 1 ? named[0] ?? null : null;
}

export const alternativesOf = (index: MapIndex, asked: string) => index.search.search(asked, { limit: MAX_ALTERNATIVES }).flatMap((result) => {
  const node = index.nodes.get(result.nodeId);
  return node ? [{ id: node.id, where: whereOf(node), head: headOf(node) }] : [];
});

async function lastChange(root: string, branch: string, file: string): Promise<{ commit: string; subject: string; at: number } | null> {
  const line = (await git(root, 'log', '-1', `--format=%h${FIELD}%s${FIELD}%ct`, branch, '--', file).catch(() => '')).trim();
  const [commit = '', subject = '', at = '0'] = line.split(FIELD);
  return commit ? { commit, subject, at: Number(at) * MS_PER_SECOND } : null;
}

const linkOf = (index: MapIndex, other: string, edge: MapEdgeRow) => {
  const node = index.nodes.get(other);
  return { id: other, edge: edge.kind, conf: edge.conf, where: node ? whereOf(node) : '' };
};

export interface ExplainAsk { root: string; branch: string; budget: number }

export async function explainNode(index: MapIndex, target: MapNodeRow, ask: ExplainAsk) {
  const incident = index.incidentEdges([target.id]);
  const children = incident.filter((edge) => edge.from_id === target.id && CHILD_EDGES.has(edge.kind)).map((edge) => edge.to_id);
  const own = new Set([target.id, ...children]);
  const around = index.incidentEdges(own).filter((edge) => !CHILD_EDGES.has(edge.kind));
  const uses = around.filter((edge) => own.has(edge.from_id) && !own.has(edge.to_id)).map((edge) => linkOf(index, edge.to_id, edge));
  const usedBy = around.filter((edge) => own.has(edge.to_id) && !own.has(edge.from_id)).map((edge) => linkOf(index, edge.from_id, edge));
  const tests = [...new Set(usedBy.filter((link) => TEST_FILE.test(link.where)).map((link) => link.where.split(COLON)[0] ?? ''))];
  const node = { id: target.id, kind: target.kind === MAP_NODE.file ? MAP_NODE.file : target.sub, where: whereOf(target), head: headOf(target), area: target.area };
  const fixed = { node, tests, changed: await lastChange(ask.root, ask.branch, target.file), read: `${target.file}:${target.line}-${target.end}` };
  const room = Math.max(ask.budget - estimateTokens(JSON.stringify(fixed)), 0);
  const childPart = fitList(children.map((id) => id.slice(id.indexOf(NAME_JOIN) + 1)).slice(0, MAX_LINKS), room / LIST_SHARES);
  const usePart = fitList(uses.slice(0, MAX_LINKS), room / LIST_SHARES);
  const userPart = fitList(usedBy.slice(0, MAX_LINKS), room / LIST_SHARES);
  return {
    ...fixed,
    ...(children.length ? { inside: childPart.kept } : {}),
    uses: usePart.kept, uses_total: uses.length,
    used_by: userPart.kept, used_by_total: usedBy.length,
    cut: childPart.cut + usePart.cut + userPart.cut + Math.max(children.length - MAX_LINKS, 0) + Math.max(uses.length - MAX_LINKS, 0) + Math.max(usedBy.length - MAX_LINKS, 0),
  };
}

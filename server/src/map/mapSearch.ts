import type { MapEdgeRow, MapNodeRow } from '../db.js';
import type { EdgeType } from './mapTypes.shared.js';
import type { MapIndex } from './mapIndex.js';
import type { SearchResult } from './search.js';
import { estimateTokens, fitList, truncate } from './budget.js';

const MAX_EXPANDED = 15;
const MAX_REASONS = 3;
const SCORE_DIGITS = 3;
const HEAD_TOKENS = 25;
const DEFAULT_EDGE_WEIGHT = 0.5;
const STRONG = 1;
const MEDIUM = 0.7;
const WEAK = 0.35;
export const TEST_PLACE = /(^|\/)(test|tests|__tests__|test-d|spec)\/|\.(test|spec|test-d)\.[cm]?[jt]sx?$/;
const TEST_WORD = /\btests?\b|\bspec\b/i;
const EDGE_WEIGHTS: Partial<Record<EdgeType, number>> = { calls: STRONG, contains: MEDIUM, inherits: MEDIUM, implements: MEDIUM, imports: WEAK, tested_by: WEAK, documents: WEAK, depends_on: WEAK };
const BUILT_WEIGHTS: Partial<Record<EdgeType, number>> = { contains: 1, imports: 0.7, calls: 0.8 };
const WHY = { exact: 'exact', prefix: 'prefix', name: 'name', path: 'path', summary: 'summary', head: 'head' } as const;
const EXACT_TIER = 2;
const PREFIX_TIER = 1;

export const whereOf = (node: MapNodeRow) => (node.kind === 'file' ? node.file : `${node.file}:${node.line}`);
export const headOf = (node: MapNodeRow) => truncate(node.head, HEAD_TOKENS);

function whyOf(result: SearchResult): string {
  if (result.tier === EXACT_TIER) return WHY.exact;
  if (result.tier === PREFIX_TIER) return WHY.prefix;
  if (result.matchedFields.includes('name') || result.matchedFields.includes('id')) return WHY.name;
  if (result.matchedFields.includes('filePath')) return WHY.path;
  return result.matchedFields.includes('summary') ? WHY.summary : WHY.head;
}

function testsLast(results: SearchResult[], index: MapIndex, query: string): SearchResult[] {
  if (TEST_WORD.test(query)) return results;
  const isTest = (result: SearchResult) => TEST_PLACE.test(index.nodes.get(result.nodeId)?.file ?? '');
  return [...results.filter((result) => !isTest(result)), ...results.filter(isTest)];
}

interface Candidate { score: number; reasons: Set<string> }
function addContribution(candidates: Map<string, Candidate>, index: MapIndex, at: { seed: string; neighbor: string; edge: MapEdgeRow; relevance: number }): void {
  const contribution = at.relevance * (EDGE_WEIGHTS[at.edge.kind] ?? WEAK) * (BUILT_WEIGHTS[at.edge.kind] ?? DEFAULT_EDGE_WEIGHT) / Math.sqrt(Math.max(1, index.degree.get(at.neighbor) ?? 0));
  if (contribution <= 0) return;
  const candidate = candidates.get(at.neighbor) ?? { score: 0, reasons: new Set<string>() };
  candidate.score += contribution;
  const name = index.nodes.get(at.seed)?.name ?? at.seed;
  candidate.reasons.add(at.seed === at.edge.from_id ? `${at.edge.kind} from ${name}` : `${at.edge.kind} to ${name}`);
  candidates.set(at.neighbor, candidate);
}

export function neighboursOf(index: MapIndex, seeds: SearchResult[]): { id: string; reasons: string[] }[] {
  const relevance = new Map(seeds.map((seed) => [seed.nodeId, 1 - seed.score]));
  const candidates = new Map<string, Candidate>();
  for (const edge of index.incidentEdges(relevance.keys())) {
    for (const [seed, neighbor] of [[edge.from_id, edge.to_id], [edge.to_id, edge.from_id]] as const) {
      const seedRelevance = relevance.get(seed);
      if (seedRelevance === undefined || relevance.has(neighbor) || !index.nodes.has(neighbor)) continue;
      addContribution(candidates, index, { seed, neighbor, edge, relevance: seedRelevance });
    }
  }
  return [...candidates].sort(([a, left], [b, right]) => right.score - left.score || a.localeCompare(b)).slice(0, MAX_EXPANDED).map(([id, candidate]) => ({ id, reasons: [...candidate.reasons].sort().slice(0, MAX_REASONS) }));
}

export interface SearchAsk { query: string; kind?: string | undefined; area?: string | undefined; limit: number; budget: number; strong?: boolean | undefined }
const MIN_RELEVANCE = 0.4;
export function strongOnly(results: SearchResult[]): SearchResult[] {
  if (results.some((result) => result.tier === EXACT_TIER)) return results.filter((result) => result.tier >= PREFIX_TIER);
  return results.filter((result) => result.tier >= PREFIX_TIER || 1 - result.score >= MIN_RELEVANCE);
}

const inArea = (node: MapNodeRow, area: string) => node.area === area || node.file === area || node.file.startsWith(`${area.replace(/\/$/, '')}/`);

export function searchMap(index: MapIndex, ask: SearchAsk) {
  const wide = index.search.search(ask.query, { ...(ask.kind ? { kinds: [ask.kind] } : {}) });
  const placed = wide.filter((result) => { const node = index.nodes.get(result.nodeId); return node && (!ask.area || inArea(node, ask.area)); });
  const kept = testsLast(ask.strong ? strongOnly(placed) : placed, index, ask.query);
  const seeds = kept.slice(0, ask.limit);
  const hits = seeds.flatMap((result) => {
    const node = index.nodes.get(result.nodeId);
    return node ? [{ id: node.id, kind: node.kind === 'file' ? 'file' : node.sub, where: whereOf(node), head: headOf(node), area: node.area, why: whyOf(result), score: Number((1 - result.score).toFixed(SCORE_DIGITS)) }] : [];
  });
  const near = neighboursOf(index, seeds).flatMap(({ id, reasons }) => { const node = index.nodes.get(id); return node ? [{ id, where: whereOf(node), via: reasons }] : []; });
  const hitPart = fitList(hits, ask.budget);
  const nearPart = fitList(near, ask.budget - estimateTokens(JSON.stringify(hitPart.kept)));
  return { hits: hitPart.kept, near: nearPart.kept, more: Math.max(kept.length - seeds.length, 0), cut: hitPart.cut + nearPart.cut };
}

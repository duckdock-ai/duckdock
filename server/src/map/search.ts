import MiniSearch from 'minisearch';
import { CJK, normalizeIdentifier, tokenize, tokenizeQuery } from './searchTokenizer.js';

export interface SearchDoc { id: string; kind: string; name: string; filePath: string; summary: string; head: string; words: string }
export interface SearchResult { nodeId: string; score: number; rawScore: number; matchedFields: string[]; tier: number }
export interface SearchOptions { kinds?: string[]; limit?: number }
export interface SearchEngine { search: (query: string, options?: SearchOptions) => SearchResult[] }

const BOOST = { name: 4, filePath: 3, id: 3, summary: 1.5, head: 1, words: 0.5 };
const FIELDS = Object.keys(BOOST);
const BM25 = { k: 1.2, b: 0.7, d: 0.5 };
const DEFAULT_LIMIT = 50;
const FUZZY_FROM_CHARS = 4;
const FUZZY = 0.2;
const QUALITY_DAMPING = 3;
const PREFIX_BASE = 0.03;
const PREFIX_SPAN = 0.15;
const OTHER_BASE = 0.2;
const OTHER_SPAN = 0.8;
const TIER = { exact: 2, prefix: 1, other: 0 } as const;

const fieldOf = (doc: SearchDoc, field: string): string => (field === 'name' ? doc.name : field === 'filePath' ? doc.filePath : field === 'id' ? doc.id : field === 'summary' ? doc.summary : field === 'head' ? doc.head : field === 'words' ? doc.words : '');

function tierOf(doc: SearchDoc, exactQuery: string): number {
  const path = normalizeIdentifier(doc.filePath);
  const identifiers = [normalizeIdentifier(doc.id), normalizeIdentifier(doc.name), path, path.split('/').at(-1) ?? ''];
  if (identifiers.includes(exactQuery)) return TIER.exact;
  return identifiers.some((id) => id.startsWith(exactQuery)) ? TIER.prefix : TIER.other;
}

function scoreOf(tier: number, raw: number, top: number): number {
  const quality = raw / (raw + QUALITY_DAMPING);
  const relative = top ? raw / top : 0;
  if (tier === TIER.exact) return 0;
  return tier === TIER.prefix ? PREFIX_BASE + PREFIX_SPAN * (1 - relative * quality) : OTHER_BASE + OTHER_SPAN * (1 - relative * quality);
}

export function createSearchEngine(docs: SearchDoc[]): SearchEngine {
  const index = new MiniSearch<SearchDoc>({ fields: FIELDS, extractField: fieldOf, tokenize, searchOptions: { bm25: BM25 } });
  index.addAll(docs);
  const byId = new Map(docs.map((doc) => [doc.id, doc]));
  const search = (query: string, options: SearchOptions = {}): SearchResult[] => {
    if (!query.trim()) return [];
    const limit = options.limit ?? DEFAULT_LIMIT;
    if (limit <= 0) return [];
    const exactQuery = normalizeIdentifier(query.trim());
    const kinds = options.kinds?.length ? new Set(options.kinds) : null;
    const found = index.search(query, {
      tokenize: tokenizeQuery,
      boost: BOOST,
      prefix: (term) => !CJK.test(term),
      fuzzy: (term) => (!CJK.test(term) && term.length >= FUZZY_FROM_CHARS ? FUZZY : false),
      filter: (result) => !kinds || kinds.has(byId.get(String(result.id))?.kind ?? ''),
    }).flatMap((result) => { const doc = byId.get(String(result.id)); return doc ? [{ result, tier: tierOf(doc, exactQuery) }] : []; });
    const top = found.reduce((best, { result }) => Math.max(best, result.score), 0);
    return found.map(({ result, tier }) => ({ nodeId: String(result.id), score: scoreOf(tier, result.score, top), rawScore: result.score, matchedFields: [...new Set(Object.values(result.match).flat())].sort(), tier }))
      .sort((a, b) => a.score - b.score || b.rawScore - a.rawScore || a.nodeId.localeCompare(b.nodeId))
      .slice(0, limit);
  };
  return { search };
}

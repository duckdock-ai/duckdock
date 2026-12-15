import { createHash } from 'node:crypto';
import { dropRef, everyMemory, getMemory, getSetting, matchChunks, replaceChunks, setSetting, type ChunkDraft, type FoundChunk, type KnowledgeSourceId, type MemoryEntry } from '../db.js';
import { onAnnounced } from '../platform/bus.js';
import { splitSections, type Section } from './sections.shared.js';
import { INVISIBLE_SIGN, suspicionOf, withoutInvisible } from './suspicious.js';

export const CHUNKER = '3';
const CHUNKER_KEY = 'knowledge_chunker';
const CHUNK_TOKENS = 400;
const OVERLAP_TOKENS = 80;
const ASCII_LIMIT = 128;
const ASCII_TOKEN = 0.25;

export const hashOf = (...parts: string[]) => createHash('sha256').update(parts.join('\u0000')).digest('hex');

export function tokensOf(text: string): number {
  let tokens = 0;
  for (let i = 0; i < text.length; i++) tokens += text.charCodeAt(i) < ASCII_LIMIT ? ASCII_TOKEN : 1;
  return Math.ceil(tokens);
}

interface Unit { text: string; glue: string }
function reachAt(text: string): number {
  let tokens = 0;
  for (let i = 0; i < text.length; i++) {
    tokens += text.charCodeAt(i) < ASCII_LIMIT ? ASCII_TOKEN : 1;
    if (tokens >= CHUNK_TOKENS) return i + 1;
  }
  return text.length;
}
function slices(line: string): string[] {
  const out: string[] = [];
  let rest = line;
  while (tokensOf(rest) > CHUNK_TOKENS) {
    const reach = reachAt(rest);
    const space = rest.lastIndexOf(' ', reach);
    const at = space > 0 ? space : reach;
    out.push(rest.slice(0, at));
    rest = rest.slice(at).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}
function units(body: string): Unit[] {
  return body.split(/\n{2,}/).flatMap((paragraph): Unit[] => {
    if (tokensOf(paragraph) <= CHUNK_TOKENS) return [{ text: paragraph, glue: '\n\n' }];
    return paragraph.split('\n').flatMap((line) => (tokensOf(line) <= CHUNK_TOKENS ? [line] : slices(line))).map((text, i) => ({ text, glue: i ? '\n' : '\n\n' }));
  });
}
const joined = (list: Unit[]) => list.map((u, i) => (i ? u.glue : '') + u.text).join('');

function pieces(body: string): string[] {
  const out: string[] = [];
  let now: Unit[] = [];
  let size = 0;
  for (const unit of units(body)) {
    const tokens = tokensOf(unit.text);
    if (size && size + tokens > CHUNK_TOKENS) {
      out.push(joined(now));
      const last = now[now.length - 1];
      now = last && tokensOf(last.text) <= OVERLAP_TOKENS && tokensOf(last.text) + tokens <= CHUNK_TOKENS ? [last] : [];
      size = now.reduce((sum, u) => sum + tokensOf(u.text), 0);
    }
    now.push(unit);
    size += tokens;
  }
  if (now.length) out.push(joined(now));
  return out;
}

const SUBHEADING = /^(#{3,6})\s+(.+?)\s*$/;
const FENCE = /^\s*(```|~~~)/;
const PATH_GLUE = ' › ';
interface Part { heading: string; body: string }
function parts(section: Section): Part[] {
  const out: Part[] = [];
  const path: { level: number; heading: string }[] = [];
  let lines: string[] = [];
  let fenced = false;
  const headingNow = () => [section.heading, ...path.map((p) => p.heading)].filter(Boolean).join(PATH_GLUE);
  let heading = headingNow();
  const flush = () => { const body = lines.join('\n').trim(); if (body) out.push({ heading, body }); lines = []; };
  for (const line of section.body.split('\n')) {
    if (FENCE.test(line)) fenced = !fenced;
    const sub = fenced ? null : SUBHEADING.exec(line);
    if (!sub) { lines.push(line); continue; }
    flush();
    const level = sub[1]?.length ?? 0;
    while (path.length && (path[path.length - 1]?.level ?? 0) >= level) path.pop();
    path.push({ level, heading: sub[2] ?? '' });
    heading = headingNow();
  }
  flush();
  return out;
}

export interface Marked { text: string; flag: string }
export function chunkText(raw: string): Marked[] {
  const clean = withoutInvisible(raw).trim();
  const hidden = clean !== raw.trim() ? INVISIBLE_SIGN : '';
  return pieces(clean).map((text) => ({ text, flag: [hidden, suspicionOf(text)].filter(Boolean).join('; ') }));
}
export function chunkBody(title: string, body: string): ChunkDraft[] {
  return splitSections(body).flatMap((section) => parts(section).flatMap((part) => chunkText(part.body).map((piece) => ({ heading: part.heading, ...piece }))).map(({ heading, text, flag }, part) => ({ section: section.id, part, heading, text, flag, hash: hashOf(title, heading, text) })));
}
export function chunkPage(e: Pick<MemoryEntry, 'title' | 'body'>): ChunkDraft[] {
  const drafts = chunkBody(e.title, e.body);
  return drafts.length ? drafts : [{ section: '', part: 0, heading: '', text: '', hash: hashOf(e.title) }];
}

const PAGES = 'pages';
const indexEntry = (e: MemoryEntry) => replaceChunks({ project_id: e.project_id, source: PAGES, ref: e.id, title: e.title, changed: e.updated }, chunkPage(e));
export function indexPage(id: string): void {
  const e = getMemory(id);
  if (e) indexEntry(e); else dropRef(PAGES, id);
}

export function searchChunks(projectId: string, stems: string[], limit: number, sources: KnowledgeSourceId[] = []): FoundChunk[] {
  const every = matchChunks(projectId, stems.join(' AND '), limit, sources);
  if (every.length >= limit || stems.length === 1) return every;
  const some = matchChunks(projectId, stems.join(' OR '), limit, sources).filter((c) => !every.some((x) => x.id === c.id));
  return [...every, ...some].slice(0, limit);
}

export function rechunkIfChanged(): void {
  if (getSetting(CHUNKER_KEY) === CHUNKER) return;
  for (const e of everyMemory()) indexEntry(e);
  setSetting(CHUNKER_KEY, CHUNKER);
}
onAnnounced({ memory: (e) => { if (e.id) indexPage(e.id); } });

import { createHash } from 'node:crypto';
import { everyMemory, getMemory, getSetting, matchChunks, replaceChunks, setSetting, type ChunkDraft, type FoundChunk, type MemoryEntry } from '../db.js';
import { onAnnounced } from '../platform/bus.js';
import { splitSections } from './sections.shared.js';

const CHUNKER = '2';
const CHUNKER_KEY = 'knowledge_chunker';
const CHUNK_TOKENS = 400;
const OVERLAP_TOKENS = 80;
const ASCII_LIMIT = 128;
const ASCII_TOKEN = 0.25;

const hashOf = (...parts: string[]) => createHash('sha256').update(parts.join('\u0000')).digest('hex');

export function tokensOf(text: string): number {
  let tokens = 0;
  for (let i = 0; i < text.length; i++) tokens += text.charCodeAt(i) < ASCII_LIMIT ? ASCII_TOKEN : 1;
  return Math.ceil(tokens);
}

interface Unit { text: string; glue: string }
function slices(line: string): string[] {
  const out: string[] = [];
  let from = 0;
  let tokens = 0;
  for (let i = 0; i < line.length; i++) {
    tokens += line.charCodeAt(i) < ASCII_LIMIT ? ASCII_TOKEN : 1;
    if (tokens >= CHUNK_TOKENS) { out.push(line.slice(from, i + 1)); from = i + 1; tokens = 0; }
  }
  if (from < line.length) out.push(line.slice(from));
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

export function chunkPage(e: Pick<MemoryEntry, 'title' | 'body'>): ChunkDraft[] {
  const drafts = splitSections(e.body).flatMap((section) => pieces(section.body).map((text, part) => ({ section: section.id, part, heading: section.heading, text, hash: hashOf(e.title, section.heading, text) })));
  return drafts.length ? drafts : [{ section: '', part: 0, heading: '', text: '', hash: hashOf(e.title) }];
}

export function indexPage(id: string): void {
  const e = getMemory(id);
  if (e) replaceChunks(e, chunkPage(e));
}

export function searchChunks(projectId: string, stems: string[], limit: number): FoundChunk[] {
  const every = matchChunks(projectId, stems.join(' AND '), limit);
  if (every.length >= limit || stems.length === 1) return every;
  const some = matchChunks(projectId, stems.join(' OR '), limit).filter((c) => !every.some((x) => x.id === c.id));
  return [...every, ...some].slice(0, limit);
}

if (getSetting(CHUNKER_KEY) !== CHUNKER) {
  for (const e of everyMemory()) replaceChunks(e, chunkPage(e));
  setSetting(CHUNKER_KEY, CHUNKER);
}
onAnnounced({ memory: (e) => { if (e.id) indexPage(e.id); } });

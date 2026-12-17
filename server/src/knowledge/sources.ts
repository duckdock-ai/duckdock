import { KNOWLEDGE_SOURCES, refChunks, sourceOfRef, type Chunk, type KnowledgeSourceId } from '../db.js';

export type Trust = 'rule' | 'note' | 'history' | 'outside';
export interface SourceHit { kind: string; trust: Trust; stamp: string }
export interface KnowledgeSource {
  id: KnowledgeSourceId;
  describe: string;
  hit(chunk: Chunk, viewer: string | null): SourceHit | null;
}

const sources = new Map<KnowledgeSourceId, KnowledgeSource>();
export function registerSource(source: KnowledgeSource): void {
  if (sources.has(source.id)) throw new Error(`the knowledge source "${source.id}" is registered already`);
  sources.set(source.id, source);
}
export const knowledgeSource = (id: KnowledgeSourceId): KnowledgeSource | undefined => sources.get(id);
export const knowledgeSources = (): KnowledgeSource[] => KNOWLEDGE_SOURCES.flatMap((id) => sources.get(id) ?? []);

const PAGE_PREFIX = 'p';
export const pageLabel = (pages: string) => (pages ? `page ${pages}` : '');
export const pageSection = (page: number) => `${PAGE_PREFIX}${page}`;

function joinParts(chunks: Chunk[]): string {
  let out = '';
  for (const chunk of chunks) {
    const tail = out.slice(out.lastIndexOf('\n\n') + 2);
    out = !out ? chunk.text : tail && chunk.text.startsWith(tail) ? `${out}${chunk.text.slice(tail.length)}` : `${out}\n\n${chunk.text}`;
  }
  return out;
}
const sectionsOf = (chunks: Chunk[]) => [...new Set(chunks.map((c) => c.section))].map((section) => {
  const parts = chunks.filter((c) => c.section === section).sort((a, b) => a.part - b.part);
  return { section, heading: parts[0]?.heading ?? '', pages: parts.map((c) => c.pages).filter(Boolean).join(', '), text: joinParts(parts) };
});
const sectionHead = (s: { section: string; heading: string; pages: string }) => `## ${s.heading || pageLabel(s.pages) || s.section} [${s.section}]`;

export function readIndexed(projectId: string, ref: string, viewer: string | null, section?: string): string | null {
  const id = sourceOfRef(projectId, ref);
  if (!id) return null;
  const chunks = refChunks(projectId, id, ref);
  const [first] = chunks;
  if (first && !knowledgeSource(id)?.hit(first, viewer)) return null;
  const all = sectionsOf(chunks);
  const title = chunks[0]?.title ?? ref;
  if (!section) return [`# ${title} [${ref}]`, ...all.map((s) => `${sectionHead(s)}\n${s.text}`)].join('\n\n');
  const one = all.find((s) => s.section === section);
  return one ? `${sectionHead(one)}\n${one.text}` : `no section "${section}"; sections: ${all.map((s) => s.section).join(', ') || 'none'}`;
}

const OUTLINE_GIST = 120;
export function outlineIndexed(projectId: string, ref: string): string | null {
  const id = sourceOfRef(projectId, ref);
  if (!id) return null;
  const chunks = refChunks(projectId, id, ref);
  const all = sectionsOf(chunks);
  return [`# ${chunks[0]?.title ?? ref} [${ref}]`, ...all.map((s) => `- ${s.section} (${s.text.length} chars)${s.heading ? `: ${s.heading}` : s.pages ? `: ${pageLabel(s.pages)}` : ''} — ${s.text.replace(/\s+/g, ' ').slice(0, OUTLINE_GIST)}`)].join('\n');
}

import { isAbsolute, relative, resolve, sep } from 'node:path';
import { getMemory, listMemory, type MemoryEntry } from '../db.js';
import { cache } from '../platform/cache.js';

const PROJECTS_KEPT = 64;
const MAX_PATHS_ON_PAGE = 12;
const PAGES_PER_CALL = 3;
const WHOLE_CHARS = 2000;
const GIST = 160;
const WHOLE_KINDS: readonly string[] = ['standard', 'gotcha'];
const QUOTED = /`([^`\s]+)`/g;
const LOOKS_LIKE_PATH = /^(?![a-z]+:\/\/)[\w.@-]+(\/[\w.@-]+)*\/?$/i;
const FILE_LINE = /:\d+(-\d+)?$/;
const EXTENSION = /\.[A-Za-z0-9]+$/;

export function pathsIn(text: string): string[] {
  const found = [...text.matchAll(QUOTED)].map((m) => (m[1] ?? '').replace(FILE_LINE, '')).filter((p) => LOOKS_LIKE_PATH.test(p) && (p.includes('/') || EXTENSION.test(p)));
  return [...new Set(found.map((p) => p.replace(/^\.\//, '')))];
}

type PathIndex = Map<string, string[]>;
const indexes = cache<PathIndex>({ name: 'knowledge.paths', maxEntries: PROJECTS_KEPT, dropOn: (drop) => ({ memory: () => drop() }) });
function indexOf(projectId: string): PathIndex {
  const held = indexes.get(projectId);
  if (held) return held;
  const index: PathIndex = new Map();
  for (const page of listMemory(projectId).filter((e) => e.status === 'active')) {
    const paths = pathsIn(page.body);
    if (paths.length > MAX_PATHS_ON_PAGE) continue;
    for (const path of paths) index.set(path, [...(index.get(path) ?? []), page.id]);
  }
  return indexes.set(projectId, index);
}

const covers = (named: string, file: string) => { const folder = named.replace(/\/$/, ''); return file === folder || file.startsWith(`${folder}/`); };
const plainText = (text: string) => text.replace(/\s+/g, ' ').trim();
function told(path: string, e: MemoryEntry): string {
  const trust = e.confirmed ? 'rule' : 'note';
  if (e.confirmed && WHOLE_KINDS.includes(e.kind) && e.body.length <= WHOLE_CHARS) return `Knowledge about ${path}: [${e.id}] ${e.kind}: ${e.title} (${trust})\n${e.body}`;
  return `Knowledge about ${path}: [${e.id}] ${e.kind}: ${e.title} (${trust}) — ${plainText(e.body).slice(0, GIST)} (memory_read ${e.id})`;
}

export interface KnownAbout { key: string; text: string }
export type GivenBefore = (key: string, text: string) => boolean;
export function knowledgeNear(projectId: string, root: string): (paths: string[], given: GivenBefore) => KnownAbout[] {
  return (paths, given) => {
    const files = paths.map((p) => relative(root, isAbsolute(p) ? p : resolve(root, p)).split(sep).join('/')).filter((p) => p && !p.startsWith('..'));
    const out = new Map<string, KnownAbout>();
    for (const [named, ids] of indexOf(projectId)) {
      const file = files.find((f) => covers(named, f));
      if (!file) continue;
      for (const id of ids) {
        const e = getMemory(id);
        const text = e && !out.has(id) ? told(named, e) : '';
        if (text && !given(id, text)) out.set(id, { key: id, text });
      }
    }
    return [...out.values()].slice(0, PAGES_PER_CALL);
  };
}

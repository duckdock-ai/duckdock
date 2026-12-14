import { useEffect, useState } from 'react';
import { api } from './api';
import type { ShownSource } from '../../../server/src/knowledge/pageSource.shared';

export const MEMORY_CHANGED = 'duckdock-memory';
export interface ListedPage { id: string; title: string; kind: string; status: string; confirmed: number; author: string; updated: number; source: ShownSource | null }

export function useMemoryList(projectId: string): ListedPage[] | null {
  const [pages, setPages] = useState<ListedPage[] | null>(null);
  useEffect(() => {
    if (!projectId) return undefined;
    const load = () => api<ListedPage[]>(`/projects/${projectId}/memory`).then(setPages).catch(() => setPages([]));
    void load();
    window.addEventListener(MEMORY_CHANGED, load);
    return () => window.removeEventListener(MEMORY_CHANGED, load);
  }, [projectId]);
  return pages;
}

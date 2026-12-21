import { api } from './api';
import { sharedLoad, useShared } from './sharedLoad';
import type { ShownSource } from '../../../server/src/knowledge/pageSource.shared';

export const MEMORY_CHANGED = 'duckdock-memory';
export interface ListedPage { id: string; title: string; kind: string; status: string; confirmed: number; author: string; updated: number; source: ShownSource | null }

const memoryLists = sharedLoad((projectId) => api<ListedPage[]>(`/projects/${projectId}/memory`).catch((): ListedPage[] => []), [MEMORY_CHANGED]);

export const useMemoryList = (projectId: string): ListedPage[] | null => useShared(memoryLists, projectId || null).value ?? null;

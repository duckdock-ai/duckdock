import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { LIST, listQuery } from './lists';
import type { ShownSource } from '../../../server/src/knowledge/pageSource.shared';

export const MEMORY_CHANGED = 'duckdock-memory';
export interface ListedPage { id: string; title: string; kind: string; status: string; confirmed: number; author: string; updated: number; source: ShownSource | null }

const memoryQuery = (projectId: string) => listQuery(LIST.memory, [projectId], () => api<ListedPage[]>(`/projects/${projectId}/memory`).catch((): ListedPage[] => []));

export const useMemoryList = (projectId: string): ListedPage[] | null => useQuery({ ...memoryQuery(projectId), enabled: !!projectId }).data ?? null;

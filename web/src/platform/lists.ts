import { QueryClient, keepPreviousData } from '@tanstack/react-query';
import { useEffect } from 'react';

export const LIST = {
  pullWaits: 'pull.waiting', asks: 'permission.list', memory: 'memory', people: 'people', setup: 'setup',
  improvements: 'improvement.list', checks: 'eval.run_list', problems: 'problem.list', conversations: 'conversations', slash: 'chat.slash',
} as const;
export type ListName = (typeof LIST)[keyof typeof LIST];

export const listClient = () => new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, refetchOnWindowFocus: false, retry: false } } });
export const lists = listClient();

export const listQuery = <T>(name: ListName, parts: readonly string[], fetch: () => Promise<T>) => ({ queryKey: [name, ...parts], queryFn: fetch, placeholderData: keepPreviousData });
export const refreshList = (name: ListName, client: QueryClient = lists) => client.invalidateQueries({ queryKey: [name] });

export function useToldFailure(error: Error | null, notify: (message: string) => void) {
  useEffect(() => { if (error) notify(error.message); }, [error, notify]);
}

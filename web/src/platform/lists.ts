import { QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

export const LIST = {
  pullWaits: 'pull.waiting', asks: 'permission.list', memory: 'memory', people: 'people', setup: 'setup',
  improvements: 'improvement.list', checks: 'eval.run_list', problems: 'problem.list', conversations: 'conversations', slash: 'chat.slash',
} as const;
export type ListName = (typeof LIST)[keyof typeof LIST];

export const listClient = () => new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, refetchOnWindowFocus: false, retry: false } } });
export const lists = listClient();

interface Asked { queryKey: readonly unknown[] }
const sameScope = (scope: readonly string[]) => <T>(previous: T | undefined, asked: Asked | undefined): T | undefined =>
  asked && scope.every((part, at) => asked.queryKey[at + 1] === part) ? previous : undefined;

export const listQuery = <T>(name: ListName, scope: readonly string[], fetch: () => Promise<T>, version = '') => ({
  queryKey: [name, ...scope, version], queryFn: fetch, placeholderData: sameScope(scope),
});
export const refreshList = (name: ListName, client: QueryClient = lists) => client.invalidateQueries({ queryKey: [name] });
export const refreshLists = (client: QueryClient = lists) => client.invalidateQueries();

export function useToldFailure(error: Error | null, notify: (message: string) => void) {
  useEffect(() => { if (error) notify(error.message); }, [error, notify]);
}

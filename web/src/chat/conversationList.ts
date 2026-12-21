import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { onChat } from '../platform/api';
import { useToldFailure } from '../platform/lists';
import { searched } from './conversationSearch';
import { api } from '../platform/api';
import { LIST, listQuery, lists, refreshList } from '../platform/lists';
import type { ContextFill } from './ContextMeter';

export interface Conversation { id: string; title: string; mode: string; updated: number; created: number; archived: number; shared: number; mine: boolean; messages: number; context: ContextFill | null }
export interface ConversationList { current: string; busy: boolean; list: Conversation[] }

const asked = (q: string) => (q ? `?q=${encodeURIComponent(q)}` : '');
const conversationsQuery = (projectId: string, q: string) => listQuery(LIST.conversations, q ? [projectId, q] : [projectId], () => api<ConversationList>(`/projects/${projectId}/conversations${asked(q)}`));

export const useConversationList = (projectId: string, q = '') => useQuery({ ...conversationsQuery(projectId, q), enabled: !!projectId && (q === '' || !!q.trim()) });
export const refreshConversations = () => refreshList(LIST.conversations);
export const changeConversations = (projectId: string, change: (list: ConversationList) => ConversationList) => {
  lists.setQueryData<ConversationList>(conversationsQuery(projectId, '').queryKey, (was) => (was ? change(was) : was));
};

const SEARCH_DELAY_MS = 200;
const NO_CONVERSATIONS: Conversation[] = [];

export function useConversationsShown(projectId: string, query: string, fail: (e: unknown) => void) {
  const [asked, setAsked] = useState('');
  const listed = useConversationList(projectId);
  const searchedList = useConversationList(projectId, asked);
  const current = listed.data?.current ?? '';
  useToldFailure(listed.error, fail);
  useEffect(() => onChat((s) => {
    if (s.type === 'chat_busy' && s.conversation_id === current) { changeConversations(projectId, (was) => ({ ...was, busy: s.busy })); if (!s.busy) void refreshConversations(); }
    else if (s.type === 'chat' && s.message.conversation_id === current && s.message.role === 'user') void refreshConversations();
    else if (s.type === 'chat_cleared' && s.project_id === projectId) void refreshConversations();
  }), [projectId, current]);
  useEffect(() => { const timer = setTimeout(() => setAsked(searched(query)), SEARCH_DELAY_MS); return () => clearTimeout(timer); }, [query]);
  return {
    all: listed.data?.list ?? NO_CONVERSATIONS,
    current,
    busy: listed.data?.busy ?? false,
    found: asked && searchedList.data ? { query: asked, list: searchedList.data.list } : null,
  };
}

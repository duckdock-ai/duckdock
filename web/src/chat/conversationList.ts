import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api, onChat } from '../platform/api';
import { LIST, listQuery, lists, refreshList, useToldFailure } from '../platform/lists';
import type { ContextFill } from './ContextMeter';

export interface Conversation { id: string; title: string; mode: string; messages: number; mine: boolean; context: ContextFill | null }
export interface ConversationList { current: string; busy: boolean; list: Conversation[] }

const conversationsQuery = (projectId: string) => listQuery(LIST.conversations, [projectId], () => api<ConversationList>(`/projects/${projectId}/conversations`));

export const useConversationList = (projectId: string) => useQuery({ ...conversationsQuery(projectId), enabled: !!projectId });
export const refreshConversations = () => refreshList(LIST.conversations);
export const changeConversations = (projectId: string, change: (list: ConversationList) => ConversationList) => {
  lists.setQueryData<ConversationList>(conversationsQuery(projectId).queryKey, (was) => (was ? change(was) : was));
};

export function useCurrentConversation(projectId: string, fail: (e: unknown) => void) {
  const listed = useConversationList(projectId);
  const current = listed.data?.current ?? '';
  useToldFailure(listed.error, fail);
  useEffect(() => onChat((s) => {
    if (s.type === 'chat_busy' && s.conversation_id === current) { changeConversations(projectId, (was) => ({ ...was, busy: s.busy })); if (!s.busy) void refreshConversations(); }
    else if (s.type === 'chat' && s.message.conversation_id === current && s.message.role === 'user') void refreshConversations();
    else if (s.type === 'chat_cleared' && s.project_id === projectId) void refreshConversations();
  }), [projectId, current]);
  return { current, busy: listed.data?.busy ?? false, now: listed.data?.list.find((c) => c.id === current) ?? null };
}

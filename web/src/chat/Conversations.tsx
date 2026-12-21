import { ContextMeter } from './ContextMeter';
import { useCallback } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { api } from '../platform/api';
import { useT } from '../platform/i18n';
import { refreshConversations, useCurrentConversation } from './conversationList';

export const OPEN_CONVERSATIONS = 'duckdock-open-conversations';

export function Conversations({ projectId, canStart, notify }: { projectId: string; canStart: boolean; notify: (m: string) => void }) {
  const t = useT();
  const fail = useCallback((e: unknown) => notify(e instanceof Error ? e.message : String(e)), [notify]);
  const { current, busy, now } = useCurrentConversation(projectId, fail);
  const start = () => api(`/projects/${projectId}/chat`, 'DELETE').then(refreshConversations).catch(fail);
  return (
    <div className="chat-top">
      <span className="chat-current" title={now?.title || t.chat.newTitle}><Text type="supporting" color="secondary" maxLines={1}>{now?.title || t.chat.newTitle}</Text></span>
      <ContextMeter fill={now?.context ?? null} busy={busy} onCompact={() => { api(`/projects/${projectId}/chat/compact`, 'POST', { conversation_id: current }).catch(fail); }} />
      {canStart && <button className="chat-new" onClick={() => void start()} disabled={busy || !now?.messages} title={busy ? t.chat.busySwitch : t.chat.clearHint}>+ {t.chat.newShort}</button>}
    </div>
  );
}

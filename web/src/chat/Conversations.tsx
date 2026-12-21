import { ContextMeter, type ContextFill } from './ContextMeter';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { api, onChat } from '../platform/api';
import { useT } from '../platform/i18n';

interface Conversation { id: string; title: string; messages: number; context: ContextFill | null }
export const OPEN_CONVERSATIONS = 'duckdock-open-conversations';

export function Conversations({ projectId, canStart, notify }: { projectId: string; canStart: boolean; notify: (m: string) => void }) {
  const t = useT();
  const [now, setNow] = useState<Conversation | null>(null);
  const [busy, setBusy] = useState(false);
  const shownNow = useRef('');
  const fail = useCallback((e: unknown) => notify(e instanceof Error ? e.message : String(e)), [notify]);
  const load = useCallback(() => api<{ current: string; busy: boolean; list: Conversation[] }>(`/projects/${projectId}/conversations`)
    .then((d) => { shownNow.current = d.current; setBusy(d.busy); setNow(d.list.find((c) => c.id === d.current) ?? null); }).catch(fail), [projectId, fail]);
  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener('duckdock-conversations', again);
    const off = onChat((s) => {
      if (s.type === 'chat_busy' && s.conversation_id === shownNow.current) { setBusy(s.busy); if (!s.busy) again(); }
      else if (s.type === 'chat' && s.message.conversation_id === shownNow.current && s.message.role === 'user') again();
      else if (s.type === 'chat_cleared' && s.project_id === projectId) again();
    });
    return () => { window.removeEventListener('duckdock-conversations', again); off(); };
  }, [load, projectId]);
  const start = () => api(`/projects/${projectId}/chat`, 'DELETE').then(load).catch(fail);
  return (
    <div className="chat-top">
      <span className="chat-current" title={now?.title || t.chat.newTitle}><Text type="supporting" color="secondary" maxLines={1}>{now?.title || t.chat.newTitle}</Text></span>
      <ContextMeter fill={now?.context ?? null} busy={busy} onCompact={() => { api(`/projects/${projectId}/chat/compact`, 'POST', { conversation_id: shownNow.current }).catch(fail); }} />
      {canStart && <button className="chat-new" onClick={() => void start()} disabled={busy || !now?.messages} title={busy ? t.chat.busySwitch : t.chat.clearHint}>+ {t.chat.newShort}</button>}
    </div>
  );
}

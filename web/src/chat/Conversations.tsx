import { ContextMeter, type ContextFill } from './ContextMeter';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ask } from '../platform/confirm';
import { Text } from '@astryxdesign/core/Text';
import { api, onChat } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { ProjectsContext } from '../platform/projectBadge';
import { showProjectView } from '../platform/route';
import { conversationsFor, searched, type Found } from './conversationSearch';

interface Conversation { id: string; title: string; updated: number; created: number; archived: number; shared: number; mine: boolean; messages: number; context: ContextFill | null }
const SEARCH_DELAY_MS = 200;
export const OPEN_CONVERSATIONS = 'duckdock-open-conversations';

export function Conversations({ projectId, notify }: { projectId: string; notify: (m: string) => void }) {
  const t = useT();
  const [all, setAll] = useState<Conversation[]>([]);
  const [found, setFound] = useState<Found<Conversation> | null>(null);
  const [current, setCurrent] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [archived, setArchived] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const projects = useContext(ProjectsContext).filter((one) => one.id !== projectId);
  const box = useRef<HTMLDivElement>(null);
  const fail = useCallback((e: unknown) => notify(e instanceof Error ? e.message : String(e)), [notify]);

  const shownNow = useRef('');
  const fetchList = useCallback((q: string) => api<{ current: string; busy: boolean; list: Conversation[] }>(`/projects/${projectId}/conversations${q ? `?q=${encodeURIComponent(q)}` : ''}`)
    .then((d) => { shownNow.current = d.current; setCurrent(d.current); setBusy(d.busy); return d.list; }), [projectId]);
  const load = useCallback((q = '') => {
    const asked = searched(q);
    return Promise.all([fetchList('').then(setAll), asked ? fetchList(asked).then((list) => setFound({ query: asked, list })) : undefined]).catch(fail);
  }, [fetchList, fail]);
  useEffect(() => {
    void load();
    const again = () => void load(query);
    window.addEventListener('duckdock-conversations', again);
    const off = onChat((s) => {
      if (s.type === 'chat_busy' && s.conversation_id === shownNow.current) { setBusy(s.busy); if (!s.busy) again(); }
      else if (s.type === 'chat' && s.message.conversation_id === shownNow.current && s.message.role === 'user') again();
      else if (s.type === 'chat_cleared' && s.project_id === projectId) again();
    });
    return () => { window.removeEventListener('duckdock-conversations', again); off(); };
  }, [load, query, projectId]);
  useEffect(() => { const timer = setTimeout(() => void load(query), SEARCH_DELAY_MS); return () => clearTimeout(timer); }, [query, load]);
  useEffect(() => { const show = () => setOpen(true); window.addEventListener(OPEN_CONVERSATIONS, show); return () => window.removeEventListener(OPEN_CONVERSATIONS, show); }, []);
  useEffect(() => {
    if (!open) return;
    const away = (ev: MouseEvent) => { if (!box.current?.contains(ev.target as Node)) setOpen(false); };
    const esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const go = (id: string) => api(`/projects/${projectId}/conversations/${id}/open`, 'POST').then(() => { setOpen(false); return load(query); }).catch(fail);
  const start = () => api(`/projects/${projectId}/chat`, 'DELETE').then(() => { setOpen(false); return load(); }).catch(fail);
  const rename = () => { if (!renaming) return; const { id, title } = renaming; setRenaming(null); api(`/conversations/${id}`, 'PATCH', { title }).then(() => load(query)).catch(fail); };
  const share = (c: Conversation) => api(`/conversations/${c.id}`, 'PATCH', { shared: !c.shared }).then(() => load(query)).catch(fail);
  const archive = (c: Conversation) => api(`/conversations/${c.id}`, 'PATCH', { archived: !c.archived }).then(() => load(query)).catch(fail);
  const move = (c: Conversation, to: string) => {
    setMoving(null);
    api<{ moved: 'now' | 'after' }>(`/conversations/${c.id}/move`, 'POST', { project_id: to }).then((r) => {
      if (r.moved === 'after') { notify(t.chat.moveAfter); return load(query); }
      setOpen(false);
      showProjectView(to, 'board');
      return undefined;
    }).catch(fail);
  };
  const remove = async (c: Conversation) => { if (await ask(t.chat.removeConversation(c.title || t.chat.untitled), t.common.delete)) api(`/conversations/${c.id}`, 'DELETE').then(() => load(query)).catch(fail); };

  const list = conversationsFor(all, found, query);
  const now = all.find((c) => c.id === current);
  const shown = list.filter((c) => (archived ? c.archived : !c.archived) && (c.messages > 0 || c.id === current));
  const kept = list.filter((c) => c.archived).length;
  const lookingInside = !!searched(query) && found?.query !== searched(query);
  const when = (ts: number) => new Date(ts).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <div className="chat-top" ref={box}>
      <button className="chat-current" onClick={() => setOpen(!open)} aria-expanded={open} title={`${t.chat.history}: ${now?.title || t.chat.newTitle}`}>
        <Text type="supporting" color="secondary" maxLines={1}>{now?.title || t.chat.newTitle}</Text>
        <span aria-hidden="true">▾</span>
      </button>
      <ContextMeter fill={now?.context ?? null} busy={busy} onCompact={() => { api(`/projects/${projectId}/chat/compact`, 'POST', { conversation_id: current }).catch(fail); }} />
      <button className="chat-new" onClick={() => void start()} disabled={busy || !now?.messages} title={busy ? t.chat.busySwitch : t.chat.clearHint}>+ {t.chat.newShort}</button>
      {open && (
        <div className="chat-history" role="dialog" aria-label={t.chat.history}>
          <input className="tree-search" type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.chat.searchHistory} aria-label={t.chat.searchHistory} />
          <div className="chat-history-list">
            <HistoryNote empty={shown.length === 0} query={query} lookingInside={lookingInside} />
            {shown.map((c) => (
              <div key={c.id} className={`chat-history-row${c.id === current ? ' active' : ''}`}>
                {renaming?.id === c.id ? (
                  <input autoFocus value={renaming.title} onChange={(e) => setRenaming({ id: c.id, title: e.target.value })} onBlur={rename} onKeyDown={(e) => { if (e.key === 'Enter') rename(); if (e.key === 'Escape') setRenaming(null); }} aria-label={t.chat.rename} />
                ) : (
                  <button className="chat-history-open" onClick={() => (c.id === current ? setOpen(false) : void go(c.id))} disabled={busy && c.id !== current} title={busy && c.id !== current ? t.chat.busySwitch : c.title}>
                    <Text weight="medium" maxLines={1}>{c.title || (c.messages ? t.chat.untitled : t.chat.newTitle)}</Text>
                    <Text type="supporting" color="secondary">{[c.id === current ? t.chat.current : '', c.mine ? (c.shared ? t.chat.sharedConversation : '') : t.chat.othersConversation, when(c.updated), t.chat.messages(c.messages)].filter(Boolean).join(' · ')}</Text>
                  </button>
                )}
                {c.mine && <span className="chat-history-actions">
                  <button onClick={() => void share(c)} title={c.shared ? t.chat.unshareConversation : t.chat.shareConversation} aria-label={c.shared ? t.chat.unshareConversation : t.chat.shareConversation}><NavIcon name={c.shared ? 'lock' : 'globe'} /></button>
                  <button onClick={() => setRenaming({ id: c.id, title: c.title })} title={t.chat.rename} aria-label={t.chat.rename}><NavIcon name="edit" /></button>
                  <button onClick={() => setMoving(moving === c.id ? null : c.id)} disabled={!projects.length} title={t.chat.moveConversation} aria-label={t.chat.moveConversation} aria-expanded={moving === c.id}><NavIcon name="move" /></button>
                  <button onClick={() => void archive(c)} title={c.archived ? t.chat.unarchive : t.chat.archive} aria-label={c.archived ? t.chat.unarchive : t.chat.archive}><NavIcon name={c.archived ? 'undo' : 'archive'} /></button>
                  <button className="danger" onClick={() => void remove(c)} title={t.common.delete} aria-label={t.common.delete}><NavIcon name="trash" /></button>
                </span>}
                {moving === c.id && <MoveTo projects={projects} onMove={(to) => move(c, to)} />}
              </div>
            ))}
          </div>
          {(archived || kept > 0) && <button className="chat-history-foot" onClick={() => setArchived(!archived)}><NavIcon name={archived ? 'back' : 'archive'} />{archived ? t.chat.showActive : t.chat.showArchived(kept)}</button>}
        </div>
      )}
    </div>
  );
}

function MoveTo({ projects, onMove }: { projects: { id: string; name: string }[]; onMove: (to: string) => void }) {
  const t = useT();
  return (
    <div className="chat-history-move" role="group" aria-label={t.chat.moveConversation}>
      <Text type="supporting" color="secondary">{t.chat.moveTo}</Text>
      {projects.map((one) => <button key={one.id} type="button" onClick={() => onMove(one.id)}>{one.name}</button>)}
    </div>
  );
}

function HistoryNote({ empty, query, lookingInside }: { empty: boolean; query: string; lookingInside: boolean }) {
  const t = useT();
  if (lookingInside) return <Text type="supporting" color="secondary">{t.chat.searchingMessages}</Text>;
  return empty ? <Text type="supporting" color="secondary">{query ? t.chat.nothingFound : t.chat.noHistory}</Text> : null;
}

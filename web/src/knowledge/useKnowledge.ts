import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, REQUEST_HEADER, type Project } from '../platform/api';
import { useT } from '../platform/i18n';
import { linkTarget, pageLink, sectionLink } from '../../../server/src/knowledge/links.shared';
import { ROUTE_CHANGED, routeChanged } from '../platform/route';
import type { ShownSource } from '../../../server/src/knowledge/pageSource.shared';

export type Kind = 'plan' | 'decision' | 'note' | 'area' | 'diagram' | 'gotcha' | 'standard';
export interface Entry { id: string; kind: Kind; title: string; body: string; author: string; task_id: string | null; updated: number; version: number; status: 'active' | 'obsolete'; parent_id: string | null; position: number; pinned: number; icon: string; layout: string; properties: string; props: string; origin: 'person' | 'lead' | 'agent' | 'review' | 'dock'; confirmed: number; source?: ShownSource | null }
export interface Draft { id?: string; kind: Kind; title: string; body: string; base?: number }
const FLASH_MS = 6000;
const CONFLICT = 409;

const asDraft = (e: Entry): Draft => ({ id: e.id, kind: e.kind, title: e.title, body: e.body, base: e.version });
const askedPage = (list: Entry[]) => { const asked = linkTarget(location.pathname + location.search); return list.find((e) => e.id === asked); };

export type Knowledge = ReturnType<typeof useKnowledge>;

export function useKnowledge(project: Project, notify: (m: string) => void, onOpen: () => void) {
  const t = useT();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [flash, setFlash] = useState<{ id: string; author: string } | null>(null);
  const [conflict, setConflict] = useState<Entry | null>(null);
  const [typing, setTyping] = useState(false);
  const [saving, setSaving] = useState(false);
  const queue = useRef<{ busy: boolean; next: Draft | null }>({ busy: false, next: null });
  const draftRef = useRef<Draft | null>(null);
  useLayoutEffect(() => { draftRef.current = draft; }, [draft]);

  const path = `/projects/${project.id}/memory`;
  const open = useCallback((e: Entry) => {
    setDraft(asDraft(e)); setConflict(null); setTyping(false); onOpen();
    history.replaceState(history.state, '', pageLink(project.id, e.id));
    routeChanged();
  }, [project.id, onOpen]);
  const load = useCallback(() => api<Entry[]>(path).then((list) => {
    setEntries(list);
    const first = draftRef.current ? undefined : askedPage(list);
    if (first) open(first);
  }).catch((e) => notify(e.message)), [path, notify, open]);
  useEffect(() => {
    void load();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onChange = (ev: Event) => {
      const d = (ev as CustomEvent<{ id?: string; author?: string }>).detail;
      if (d?.id && d.author && d.author !== 'operator') { setFlash({ id: d.id, author: d.author }); clearTimeout(timer); timer = setTimeout(() => setFlash(null), FLASH_MS); }
      void load();
    };
    window.addEventListener('duckdock-memory', onChange);
    return () => { window.removeEventListener('duckdock-memory', onChange); clearTimeout(timer); };
  }, [load]);

  const listed = useRef<Entry[] | null>(null);
  useLayoutEffect(() => { listed.current = entries; }, [entries]);
  useEffect(() => {
    const follow = () => { const asked = listed.current ? askedPage(listed.current) : undefined; if (asked && asked.id !== draftRef.current?.id) open(asked); };
    window.addEventListener(ROUTE_CHANGED, follow);
    return () => window.removeEventListener(ROUTE_CHANGED, follow);
  }, [open]);

  const current = entries?.find((e) => e.id === draft?.id);
  const [seenVersion, setSeenVersion] = useState(current?.version);
  if (current?.version !== seenVersion) {
    setSeenVersion(current?.version);
    if (current && draft && draft.base !== undefined && current.version > draft.base && !saving) setDraft({ ...draft, body: current.body, title: typing ? draft.title : current.title, base: typing ? draft.base : current.version });
  }

  const post = async (body: Record<string, unknown>): Promise<Entry | null> => {
    const res = await fetch(`/api${path}`, { method: 'POST', headers: { 'content-type': 'application/json', [REQUEST_HEADER]: '1' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (res.status === CONFLICT && data.current) { setConflict(data.current as Entry); return null; }
    if (!res.ok) throw new Error(data.error ?? String(res.status));
    setConflict(null);
    return data as Entry;
  };
  const persist = async (next: Draft, force = false) => {
    if (!next.id) return;
    if (queue.current.busy) { queue.current.next = next; return; }
    queue.current.busy = true;
    setSaving(true);
    try {
      const saved = await post({ id: next.id, kind: next.kind, title: next.title.trim() || t.memory.untitled, body: next.body, base_version: next.base, force });
      if (saved && draftRef.current?.id === saved.id) {
        const waiting = queue.current.next;
        setDraft((d) => (d && d.id === saved.id ? { ...d, base: saved.version, body: waiting ? d.body : saved.body } : d));
        if (waiting) waiting.base = saved.version;
      }
      await load();
    } catch (e) { notify(e instanceof Error ? e.message : String(e)); }
    queue.current.busy = false;
    setSaving(false);
    const waiting = queue.current.next;
    queue.current.next = null;
    const now = draftRef.current;
    if (waiting && now && now.id === waiting.id) void persist({ ...waiting, base: now.base });
  };
  const edit = (change: Partial<Draft>) => { if (!draft) return; const next = { ...draft, ...change }; setDraft(next); void persist(next); };
  const close = () => { setDraft(null); history.replaceState(history.state, '', sectionLink(project.id)); routeChanged(); };

  return { all: entries ?? [], draft, current, flash, conflict, typing, saving, setTyping, load, open, close, post, persist, edit };
}

import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { api, type Project, type State, type Task } from './api';
import { NavIcon } from './icons';
import { useT } from './i18n';
import { onPoint, type Ref, type RefKind } from './point';
import { ROUTE_CHANGED, lookingAt } from './route';
import { panelHidden } from './layout';

export type { Ref, RefKind };

const SCREEN_KEY = 'duckdock.chat.screen';
const MAX_ABOUT = 8;
const MAX_FOUND = 8;
const MENTION = /(^|\s)@([^@\n]{0,60})$/;
const FILES_DELAY_MS = 150;
const same = (a: Ref, b: Ref) => a.kind === b.kind && a.id === b.id;
const starts = (r: Ref, words: string) => Number(r.title.toLowerCase().startsWith(words));

function useLooking() {
  const [where, setWhere] = useState(lookingAt);
  useEffect(() => {
    const sync = () => setWhere(lookingAt());
    window.addEventListener('popstate', sync);
    window.addEventListener(ROUTE_CHANGED, sync);
    return () => { window.removeEventListener('popstate', sync); window.removeEventListener(ROUTE_CHANGED, sync); };
  }, []);
  return where;
}

export function usePages(projectId: string) {
  const [pages, setPages] = useState<Ref[]>([]);
  useEffect(() => {
    const load = () => api<{ id: string; title: string; status: string }[]>(`/projects/${projectId}/memory`)
      .then((list) => setPages(list.filter((e) => e.status === 'active').map((e) => ({ kind: 'page', id: e.id, title: e.title })))).catch(() => setPages([]));
    if (!projectId) return undefined;
    void load();
    window.addEventListener('duckdock-memory', load);
    return () => window.removeEventListener('duckdock-memory', load);
  }, [projectId]);
  return pages;
}

export function useChatContext(project: Project, state: State, tasks: Task[]) {
  const where = useLooking();
  const pages = usePages(project.id);
  const [about, setAbout] = useState<Ref[]>([]);
  const [tells, setTells] = useState(localStorage.getItem(SCREEN_KEY) !== 'off');
  const [skipped, setSkipped] = useState<Ref | null>(null);
  const all = useMemo<Ref[]>(() => [
    ...tasks.filter((x) => x.project_id === project.id).map((x): Ref => ({ kind: 'task', id: x.id, title: x.title })),
    ...state.agents.map((a): Ref => ({ kind: 'agent', id: a.id, title: a.name })),
    ...state.pipelines.map((p): Ref => ({ kind: 'flow', id: p.id, title: p.name })),
    ...pages,
  ], [tasks, state.agents, state.pipelines, pages, project.id]);
  const attach = useCallback((r: Ref) => setAbout((list) => (list.some((x) => same(x, r)) ? list : [...list, r].slice(-MAX_ABOUT))), []);
  useEffect(() => onPoint(attach), [attach]);
  const told = tells && !panelHidden();
  const open = all.find((r) => (r.kind === 'task' ? r.id === where.task : r.kind === 'page' ? where.view === 'memory' && r.id === where.page : r.kind === 'agent' ? where.view === 'agents' && r.id === where.item : where.view === 'pipelines' && r.id === where.item)) ?? null;
  const free = open && !about.some((r) => same(r, open)) ? open : null;
  const screen = told && free && !(skipped && same(skipped, free)) ? free : null;
  const silent = !tells && !panelHidden() ? free ?? null : null;
  return {
    projectId: project.id, all, about, screen, silent, tells,
    skip: setSkipped,
    setTells: (on: boolean) => { localStorage.setItem(SCREEN_KEY, on ? 'on' : 'off'); setTells(on); },
    attach,
    detach: (r: Ref) => setAbout((list) => list.filter((x) => !same(x, r))),
    payload: () => ({ view: told ? where.view : null, open: screen ? { kind: screen.kind, id: screen.id } : null, about: about.map(({ kind, id }) => ({ kind, id })) }),
  };
}
export type ChatContext = ReturnType<typeof useChatContext>;

function useFiles(projectId: string, typed: string | null): Ref[] {
  const [files, setFiles] = useState<Ref[]>([]);
  const asked = typed?.trim() ?? '';
  useEffect(() => {
    if (!asked) return;
    let current = true;
    const timer = window.setTimeout(() => {
      api<string[]>(`/projects/${projectId}/files?query=${encodeURIComponent(asked)}`).then((list) => { if (current) setFiles(list.map((path) => ({ kind: 'file', id: path, title: path }))); }).catch(() => { if (current) setFiles([]); });
    }, FILES_DELAY_MS);
    return () => { current = false; window.clearTimeout(timer); };
  }, [projectId, asked]);
  return asked ? files : [];
}

export function listKeys<Item>({ found, index, setAt, pick, shut }: { found: Item[] | null; index: number; setAt: (i: number) => void; pick: (item: Item) => void; shut: () => void }) {
  return (e: KeyboardEvent) => {
    if (!found) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    const chosen = found[index];
    if (step && found.length) setAt((index + step + found.length) % found.length);
    else if ((e.key === 'Enter' || e.key === 'Tab') && chosen) pick(chosen);
    else if (e.key === 'Escape') shut();
    else return;
    e.preventDefault(); e.stopPropagation();
  };
}

export function useMention(draft: string, setDraft: (text: string) => void, context: ChatContext) {
  const [at, setAt] = useState(0);
  const [shut, setShut] = useState('');
  const match = MENTION.exec(draft);
  const typed = match?.[2]?.toLowerCase() ?? '';
  const words = typed.split(/\s+/).filter(Boolean);
  const files = useFiles(context.projectId, match ? typed : null);
  const fits = (r: Ref) => { const title = r.title.toLowerCase(); return words.every((w) => title.includes(w)) && !context.about.some((x) => same(x, r)); };
  const things = match ? context.all.filter(fits).sort((a, b) => starts(b, typed) - starts(a, typed)).slice(0, MAX_FOUND) : [];
  const listed = [...things, ...files.filter(fits)].slice(0, MAX_FOUND);
  const found = match && shut !== draft && (listed.length > 0 || words.length < 2) ? listed : null;
  const index = found ? Math.min(at, Math.max(found.length - 1, 0)) : 0;
  const pick = (r: Ref) => { if (match) setDraft(draft.slice(0, match.index + (match[1]?.length ?? 0))); context.attach(r); setAt(0); };
  const onKey = listKeys({ found, index, setAt, pick, shut: () => setShut(draft) });
  return { found, index, pick, onKey };
}

export function MentionList({ mention }: { mention: ReturnType<typeof useMention> }) {
  const t = useT();
  if (!mention.found) return null;
  return (
    <ul className="mention-list" role="listbox" aria-label={t.chat.mentionAria}>
      {mention.found.length === 0 && <li className="mention-none">{t.chat.nothingFound}</li>}
      {mention.found.map((r, i) => (
        <li key={`${r.kind}:${r.id}`} role="option" aria-selected={i === mention.index}>
          <button type="button" tabIndex={-1} className={i === mention.index ? 'active' : ''} onMouseDown={(e) => { e.preventDefault(); mention.pick(r); }}>
            <span className="ref-kind">{t.chat.refKinds[r.kind]}</span><span className="ref-title">{r.title}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function ContextChips({ context }: { context: ChatContext }) {
  const t = useT();
  const { screen, silent, about } = context;
  if (!screen && !silent && !about.length) return null;
  return (
    <div className="chat-context">
      {about.map((r) => (
        <span key={`${r.kind}:${r.id}`} className="ref-chip">
          <span className="ref-kind">{t.chat.refKinds[r.kind]}</span><span className="ref-title">{r.title}</span>
          <button type="button" aria-label={t.chat.detach(r.title)} title={t.chat.detach(r.title)} onClick={() => context.detach(r)}><NavIcon name="close" /></button>
        </span>
      ))}
      {screen && (
        <span className="ref-chip screen">
          <button type="button" className="ref-attach" title={t.chat.screenHint} onClick={() => context.attach(screen)}>
            <span className="ref-kind">{t.chat.onScreen}</span><span className="ref-title">{screen.title}</span>
          </button>
          <button type="button" aria-label={t.chat.screenSkip} title={t.chat.screenSkip} onClick={() => context.skip(screen)}><NavIcon name="close" /></button>
        </span>
      )}
      {silent && (
        <span className="ref-chip screen silent">
          <button type="button" className="ref-attach" title={t.chat.screenSilentHint} onClick={() => context.setTells(true)}>
            <span className="ref-kind">{t.chat.screenSilent}</span><span className="ref-title">{silent.title}</span>
          </button>
        </span>
      )}
    </div>
  );
}

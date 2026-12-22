import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Kbd } from '@astryxdesign/core/Kbd';
import { Popover } from '@astryxdesign/core/Popover';
import { api, onChat, LOCAL_PLACE, type Project, type State } from '../platform/api';
import { ask } from '../platform/confirm';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { withMod } from '../platform/modKey';
import { viewLabels } from '../platform/viewLabels';
import { railItems } from '../platform/pluginViews';
import { goSaid } from './goKeys';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { RailMore, railGroups, RAIL_VIEWS, SIDEBAR_TOGGLE_KEY } from './Rail';
import { useWaitCounts, WaitCount } from './Mine';
import { OPEN_CONVERSATIONS } from '../chat/Conversations';
import { OPEN_PALETTE } from './Palette';
import { showPage, type View } from '../platform/route';

export const SIDEBAR_KEY = 'duckdock.sidebar';
const ROOMY_WIDTH = 1280;
const SHOWN_PER_PROJECT = 5;
const FOLDED_KEY = 'duckdock.sidebar.folded';
type RailView = (typeof RAIL_VIEWS)[number];
const SCREENS: readonly RailView[] = ['board', 'live', 'memory', 'agents', 'pipelines'];

export interface RecentConversation { id: string; project_id: string; title: string; updated: number; messages: number; mine: boolean; shared: number; current: boolean; busy: boolean }

const startsOpen = () => { const saved = localStorage.getItem(SIDEBAR_KEY); return saved ? saved === 'open' : window.innerWidth >= ROOMY_WIDTH; };
export function useSidebar(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(startsOpen);
  const set = useCallback((next: boolean) => { localStorage.setItem(SIDEBAR_KEY, next ? 'open' : 'closed'); setOpen(next); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === SIDEBAR_TOGGLE_KEY) { e.preventDefault(); setOpen((was) => { localStorage.setItem(SIDEBAR_KEY, was ? 'closed' : 'open'); return !was; }); } };
    const show = () => set(true);
    window.addEventListener('keydown', key);
    window.addEventListener(OPEN_CONVERSATIONS, show);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener(OPEN_CONVERSATIONS, show); };
  }, [set]);
  return [open, set];
}

let lastRecent: RecentConversation[] | null = null;
function useRecent(): [RecentConversation[] | null, () => void] {
  const [list, setList] = useState<RecentConversation[] | null>(lastRecent);
  const load = useCallback(() => { api<RecentConversation[]>('/conversations/recent').then((got) => { lastRecent = got; setList(got); }).catch(() => undefined); }, []);
  useEffect(() => {
    load();
    window.addEventListener('duckdock-conversations', load);
    const off = onChat((s) => { if (s.type === 'chat_busy' || s.type === 'chat_cleared' || (s.type === 'chat' && s.message.role === 'user')) load(); });
    return () => { window.removeEventListener('duckdock-conversations', load); off(); };
  }, [load]);
  return [list, load];
}

function useFolded(): [string[], (id: string) => void] {
  const [folded, setFolded] = useState<string[]>(() => { try { const raw: unknown = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? '[]'); return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } });
  const toggle = (id: string) => { const next = folded.includes(id) ? folded.filter((x) => x !== id) : [...folded, id]; localStorage.setItem(FOLDED_KEY, JSON.stringify(next)); setFolded(next); };
  return [folded, toggle];
}

interface SidebarProps {
  state: State; project: Project; view: View; me: string | null; chatOn: { project: string; conversation: string | null };
  waits: ReactNode; bottom: ReactNode; notify: (m: string) => void;
  onView: (view: View) => void; onBoard: (project: string) => void; onAddProject: () => void; onNewTask: () => void;
  onConversation: (project: string, conversation: string | null) => void; onCollapse: () => void;
}

function NewMenu({ project, onAddProject, onNewTask, onConversation, notify }: Pick<SidebarProps, 'project' | 'onAddProject' | 'onNewTask' | 'onConversation' | 'notify'>) {
  const t = useT();
  const newPage = () => { api<{ id: string }>(`/projects/${project.id}/memory`, 'POST', { kind: 'note', title: t.memory.untitled, body: '' }).then((made) => showPage(project.id, made.id)).catch((e: Error) => notify(e.message)); };
  const items = [
    { label: t.sidebar.newConversation, icon: <NavIcon name="chat" />, onClick: () => { api(`/projects/${project.id}/chat`, 'DELETE').then(() => onConversation(project.id, null)).catch((e: Error) => notify(e.message)); } },
    { label: t.sidebar.newTask, icon: <NavIcon name="board" />, onClick: onNewTask },
    { label: t.sidebar.newPage, icon: <NavIcon name="memory" />, onClick: newPage },
    { type: 'divider' as const },
    { label: t.sidebar.newProject, icon: <NavIcon name="folder" />, onClick: onAddProject },
  ];
  return <DropdownMenu items={items} alignment="start" menuWidth={220} renderTrigger={(trigger) => <button {...trigger} type="button" className="sidebar-row sidebar-new"><NavIcon name="plus" /><span className="sidebar-label">{t.sidebar.newMenu}</span></button>} />;
}

export function Sidebar(props: SidebarProps) {
  const { state, project, view, me, waits, bottom, notify, onView, onCollapse } = props;
  const t = useT();
  const labels = viewLabels(t);
  const [recent, reload] = useRecent();
  const [, onCount, waitingBy] = useWaitCounts();
  const more = railGroups(railItems(RAIL_VIEWS, state.plugins ?? [])).more;
  const live = state.tasks.filter((x) => !x.archived);
  return (
    <>
    <button type="button" className="sidebar-scrim" tabIndex={-1} aria-label={t.sidebar.collapse} onClick={onCollapse} />
    <nav className="sidebar" aria-label={t.sidebar.aria}>
      {state.projects.map((p) => <WaitCount key={p.id} tasks={live.filter((x) => x.project_id === p.id)} me={me} projectId={p.id} onCount={onCount} />)}
      <div className="sidebar-top">
        <div className="sidebar-head">
          <NewMenu {...props} />
          <button type="button" className="sidebar-icon" aria-label={`${t.sidebar.collapse} · ${withMod(SIDEBAR_TOGGLE_KEY)}`} title={`${t.sidebar.collapse} · ${withMod(SIDEBAR_TOGGLE_KEY)}`} onClick={onCollapse}><NavIcon name="rail" /></button>
        </div>
        <button type="button" className="sidebar-row" onClick={() => window.dispatchEvent(new Event(OPEN_PALETTE))}><NavIcon name="search" /><span className="sidebar-label">{t.sidebar.search}</span><Kbd keys="mod+k" className="sidebar-kbd" /></button>
        <button type="button" className={`sidebar-row${view === 'mine' ? ' on' : ''}`} aria-current={view === 'mine' ? 'page' : undefined} data-keys={goSaid(t, 'mine')} onClick={() => onView('mine')}><NavIcon name="mine" /><span className="sidebar-label">{labels.mine}</span>{waits}</button>
        <div className="sidebar-screens" role="group" aria-label={t.sidebar.screens}>
          {SCREENS.map((v) => <Tooltip key={v} content={`${labels[v]} · ${goSaid(t, v)}`} placement="below" alignment="start" hasHoverIndication={false}><button type="button" className={view === v ? 'on' : ''} aria-current={view === v ? 'page' : undefined} aria-label={labels[v]} onClick={() => onView(v)}><NavIcon name={v} /></button></Tooltip>)}
          <RailMore items={more} plugins={state.plugins ?? []} view={view} labels={labels} onView={onView} />
        </div>
      </div>
      <div className="sidebar-scroll">
        <Groups state={state} here={project.id} list={recent} waitingBy={waitingBy} chatOn={props.chatOn} onBoard={props.onBoard} onConversation={props.onConversation} onChanged={reload} notify={notify} />
      </div>
      <div className="sidebar-foot">{bottom}</div>
    </nav>
    </>
  );
}

interface GroupsProps { state: State; here: string; list: RecentConversation[] | null; waitingBy: Record<string, number>; chatOn: SidebarProps['chatOn']; onBoard: (project: string) => void; onConversation: (project: string, conversation: string) => void; onChanged: () => void; notify: (m: string) => void }
function Groups({ state, here, list, waitingBy, chatOn, onBoard, onConversation, onChanged, notify }: GroupsProps) {
  const t = useT();
  const [folded, toggle] = useFolded();
  const [all, setAll] = useState<string[]>([]);
  if (!list) return null;
  return (
    <>
      {state.projects.map((p) => {
        const running = state.tasks.filter((x) => x.project_id === p.id && x.status === 'running').length;
        const waiting = waitingBy[p.id] ?? 0;
        const talks = list.filter((c) => c.project_id === p.id);
        const open = !folded.includes(p.id);
        const shown = all.includes(p.id) ? talks : talks.slice(0, SHOWN_PER_PROJECT);
        const on = (c: RecentConversation) => chatOn.conversation === c.id || (chatOn.conversation === null && c.current && chatOn.project === c.project_id);
        return (
          <section key={p.id} className={`sidebar-group${p.id === here ? ' here' : ''}`} aria-label={p.name}>
            <div className="sidebar-group-head">
              <button type="button" className="sidebar-fold" aria-expanded={open} aria-label={t.sidebar.fold(p.name)} onClick={() => toggle(p.id)}><NavIcon name={open ? 'down' : 'next'} /></button>
              <button type="button" className="sidebar-group-name" aria-current={p.id === here ? 'true' : undefined} title={t.sidebar.openProject(p.name)} onClick={() => onBoard(p.id)}>{p.name}</button>
              {running > 0 && <span className="sidebar-dot" role="img" aria-label={t.sidebar.running(running)} title={t.sidebar.running(running)} />}
              {waiting > 0 && <span className="sidebar-waiting" title={t.sidebar.waiting(waiting)}>{waiting}</span>}
            </div>
            {open && shown.map((c) => <ConversationRow key={c.id} c={c} on={on(c)} state={state} onOpen={() => onConversation(p.id, c.id)} onChanged={onChanged} notify={notify} />)}
            {open && talks.length > SHOWN_PER_PROJECT && <button type="button" className="sidebar-more" onClick={() => setAll(all.includes(p.id) ? all.filter((x) => x !== p.id) : [...all, p.id])}>{all.includes(p.id) ? t.sidebar.showFewer : t.sidebar.showAll(talks.length)}</button>}
          </section>
        );
      })}
    </>
  );
}

function ConversationRow({ c, on, state, onOpen, onChanged, notify }: { c: RecentConversation; on: boolean; state: State; onOpen: () => void; onChanged: () => void; notify: (m: string) => void }) {
  const t = useT();
  const [renaming, setRenaming] = useState<string | null>(null);
  const title = c.title || t.sidebar.untitled;
  const done = (work: Promise<unknown>) => { work.then(onChanged).catch((e: Error) => notify(e.message)); };
  const rename = () => { if (renaming !== null && renaming.trim() && renaming !== c.title) done(api(`/conversations/${c.id}`, 'PATCH', { title: renaming.trim() })); setRenaming(null); };
  const items = [
    { label: t.chat.rename, onClick: () => setRenaming(c.title) },
    ...state.projects.filter((p) => p.id !== c.project_id).map((p) => ({ label: t.sidebar.moveTo(p.name), onClick: () => done(api(`/conversations/${c.id}/move`, 'POST', { project_id: p.id })) })),
    { label: t.chat.archive, onClick: () => done(api(`/conversations/${c.id}`, 'PATCH', { archived: true })) },
    { type: 'divider' as const },
    { label: t.common.delete, onClick: () => { void ask(t.chat.removeConversation(title), t.common.delete).then((yes) => { if (yes) done(api(`/conversations/${c.id}`, 'DELETE')); }); } },
  ];
  if (renaming !== null) return <input className="sidebar-rename" autoFocus value={renaming} aria-label={t.chat.rename} onChange={(e) => setRenaming(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === 'Enter') rename(); if (e.key === 'Escape') setRenaming(null); }} />;
  return (
    <div className={`sidebar-conv${on ? ' on' : ''}`}>
      <button type="button" className="sidebar-conv-open" aria-current={on ? 'true' : undefined} title={title} onClick={onOpen}>{title}</button>
      {c.busy && <span className="sidebar-busy" role="img" aria-label={t.sidebar.working} />}
      {c.mine && <DropdownMenu items={items} alignment="end" menuWidth={240} renderTrigger={(trigger) => <button {...trigger} type="button" className="sidebar-conv-menu" aria-label={t.sidebar.conversationMenu(title)}><NavIcon name="more" /></button>} />}
    </div>
  );
}

function placesOf(state: State, thisMachine: string) {
  const running = state.tasks.filter((x) => x.status === 'running');
  const placeOf = (p: Project) => p.place_id || LOCAL_PLACE;
  const all = [{ id: LOCAL_PLACE, name: thisMachine, state: 'ok' }, ...(state.places ?? []).filter((p) => p.id !== LOCAL_PLACE).map((p) => ({ id: p.id, name: p.name, state: p.state }))];
  return all.map((place) => ({ ...place, slots: state.projects.filter((p) => placeOf(p) === place.id).reduce((sum, p) => sum + p.slots, 0), used: running.filter((x) => (x.placed_on || LOCAL_PLACE) === place.id).length }));
}

export function WhereAgentsRun({ state, activity }: { state: State; activity: ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const places = placesOf(state, t.sidebar.thisMachine);
  const health = places.some((p) => p.state === 'unreachable') ? 'unreachable' : places.every((p) => p.state === 'ok') ? 'ok' : 'unknown';
  const used = places.reduce((sum, p) => sum + p.used, 0);
  const card = (
    <div className="sidebar-places">
      <b>{t.sidebar.whereAgentsRun}</b>
      {places.map((place) => (
        <div key={place.id} className="sidebar-place">
          <span className={`sidebar-health ${place.state}`} role="img" aria-label={t.sidebar.placeStates[place.state] ?? place.state} />
          <span className="sidebar-label">{place.name}</span>
          {place.slots > 0 && <span className="sidebar-count">{t.sidebar.slotsUsed(place.used, place.slots)}</span>}
        </div>
      ))}
      {activity}
    </div>
  );
  return (
    <Popover content={card} isOpen={open} onOpenChange={setOpen} placement="above" alignment="start">
      <button type="button" className="sidebar-icon sidebar-health-button" aria-label={`${t.sidebar.whereAgentsRun}: ${t.sidebar.placeStates[health] ?? health}`} title={t.sidebar.whereAgentsRun}>
        <span className={`sidebar-health ${health}`} aria-hidden="true" />{used > 0 && <span className="sidebar-used">{used}</span>}
      </button>
    </Popover>
  );
}

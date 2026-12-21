import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { api, isEpic, onChat, LOCAL_PLACE, type Project, type State, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { viewLabels } from '../platform/viewLabels';
import { railItems } from '../platform/pluginViews';
import { goSaid } from './goKeys';
import { ProjectSwitch } from './Shell';
import { ProjectGlyph } from './ProjectGlyph';
import { RailMore, railGroups, RAIL_VIEWS, type RailCounts } from './Rail';
import { useWaitCounts, WaitCount } from './Mine';
import { OPEN_CONVERSATIONS } from '../chat/Conversations';
import type { View } from '../platform/route';

export const SIDEBAR_KEY = 'duckdock.sidebar';
const TOGGLE_KEY = '\\';
const RECENT_SHOWN = 6;
const PER_PROJECT_SHOWN = 5;
type RailView = (typeof RAIL_VIEWS)[number];
const SIDEBAR_TOP: readonly RailView[] = ['mine', 'board', 'live'];
const SIDEBAR_TOOLS: readonly RailView[] = ['memory', 'agents', 'pipelines'];

export interface RecentConversation { id: string; project_id: string; title: string; updated: number; messages: number; mine: boolean; shared: number; current: boolean; busy: boolean }

export function useSidebar(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(localStorage.getItem(SIDEBAR_KEY) === 'open');
  const set = useCallback((next: boolean) => { localStorage.setItem(SIDEBAR_KEY, next ? 'open' : 'closed'); setOpen(next); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === TOGGLE_KEY) { e.preventDefault(); set(localStorage.getItem(SIDEBAR_KEY) !== 'open'); } };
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

interface SidebarProps {
  state: State; project: Project; view: View; me: string | null; chatOn: { project: string; conversation: string | null };
  counts: RailCounts; waits: ReactNode; bottom: ReactNode; notify: (m: string) => void;
  onView: (view: View) => void; onProject: (id: string) => void; onAddProject: () => void; onNewTask: () => void;
  onConversation: (project: string, conversation: string | null) => void; onTask: (project: string, task: string) => void; onCollapse: () => void;
}

export function Sidebar(props: SidebarProps) {
  const { state, project, view, me, counts, waits, bottom, notify, onView, onProject, onAddProject, onNewTask, onConversation, onCollapse } = props;
  const t = useT();
  const labels = viewLabels(t);
  const [recent, reload] = useRecent();
  const [, onCount, waitingBy] = useWaitCounts();
  const groups = railGroups(railItems(RAIL_VIEWS, state.plugins ?? []));
  const live = state.tasks.filter((x) => !x.archived);
  const fail = (e: Error) => notify(e.message);
  const newItems = [
    { label: t.sidebar.newTask, icon: <NavIcon name="board" />, onClick: onNewTask },
    { label: t.sidebar.newConversation, icon: <NavIcon name="chat" />, onClick: () => { api(`/projects/${project.id}/chat`, 'DELETE').then(() => onConversation(project.id, null)).catch(fail); } },
    { label: t.sidebar.newPage, icon: <NavIcon name="memory" />, onClick: () => onView('memory') },
    { type: 'divider' as const },
    { label: t.sidebar.newProject, icon: <NavIcon name="folder" />, onClick: onAddProject },
  ];
  const navRow = (v: RailView, end?: ReactNode) => (
    <button key={v} type="button" className={`sidebar-row${view === v ? ' on' : ''}`} aria-current={view === v ? 'page' : undefined} data-keys={goSaid(t, v)} onClick={() => onView(v)}>
      <NavIcon name={v} /><span className="sidebar-label">{labels[v]}</span>{end}
    </button>
  );
  return (
    <>
    <button type="button" className="sidebar-scrim" tabIndex={-1} aria-label={t.sidebar.collapse} onClick={onCollapse} />
    <nav className="sidebar" aria-label={t.sidebar.aria}>
      {state.projects.map((p) => <WaitCount key={p.id} tasks={live.filter((x) => x.project_id === p.id)} me={me} projectId={p.id} onCount={onCount} notify={notify} />)}
      <div className="sidebar-head">
        <ProjectSwitch state={state} project={project} onSelect={onProject} onAdd={onAddProject} wide />
        <button type="button" className="icon-btn" aria-label={`${t.sidebar.collapse} · ⌘\\`} title={`${t.sidebar.collapse} · ⌘\\`} onClick={onCollapse}><NavIcon name="rail" /></button>
      </div>
      <div className="sidebar-group">
        <DropdownMenu items={newItems} alignment="start" menuWidth={220} renderTrigger={(trigger) => <button {...trigger} type="button" className="sidebar-row sidebar-new"><NavIcon name="plus" /><span className="sidebar-label">{t.sidebar.newMenu}</span><NavIcon name="down" /></button>} />
        {SIDEBAR_TOP.map((v) => navRow(v, v === 'mine' ? waits : counts[v] ? <span className="sidebar-count">{counts[v]}</span> : null))}
      </div>
      <div className="sidebar-scroll">
        <Conversations list={recent} state={state} chatOn={props.chatOn} onOpen={onConversation} onChanged={reload} notify={notify} />
        <Projects state={state} here={project.id} recent={recent ?? []} waitingBy={waitingBy} chatOn={props.chatOn} onProject={onProject} onConversation={onConversation} onTask={props.onTask} />
        <div className="sidebar-group">
          {SIDEBAR_TOOLS.map((v) => navRow(v))}
          <RailMore items={groups.more} plugins={state.plugins ?? []} view={view} labels={labels} onView={onView} wide />
        </div>
      </div>
      <div className="sidebar-foot">{bottom}</div>
    </nav>
    </>
  );
}

interface ConversationsProps { list: RecentConversation[] | null; state: State; chatOn: SidebarProps['chatOn']; onOpen: (project: string, conversation: string) => void; onChanged: () => void; notify: (m: string) => void }
function Conversations({ list, state, chatOn, onOpen, onChanged, notify }: ConversationsProps) {
  const t = useT();
  const [all, setAll] = useState(false);
  const shown = (list ?? []).filter((c) => c.messages > 0);
  const nameOf = (id: string) => state.projects.find((p) => p.id === id)?.name ?? '';
  return (
    <section className="sidebar-section" aria-label={t.sidebar.conversations}>
      <h2 className="sidebar-title">{t.sidebar.conversations}</h2>
      {list && !shown.length && <p className="sidebar-empty">{t.sidebar.noConversations}</p>}
      {(all ? shown : shown.slice(0, RECENT_SHOWN)).map((c) => (
        <ConversationRow key={c.id} c={c} on={chatOn.conversation === c.id || (chatOn.conversation === null && c.current && chatOn.project === c.project_id)} project={nameOf(c.project_id)} state={state} onOpen={() => onOpen(c.project_id, c.id)} onChanged={onChanged} notify={notify} />
      ))}
      {shown.length > RECENT_SHOWN && <button type="button" className="sidebar-more" onClick={() => setAll(!all)}>{all ? t.sidebar.showFewer : t.sidebar.showAll(shown.length)}</button>}
    </section>
  );
}

function ConversationRow({ c, on, project, state, onOpen, onChanged, notify }: { c: RecentConversation; on: boolean; project?: string; state: State; onOpen: () => void; onChanged: () => void; notify: (m: string) => void }) {
  const t = useT();
  const title = c.title || t.sidebar.untitled;
  const fail = (e: Error) => notify(e.message);
  const items = [
    ...state.projects.filter((p) => p.id !== c.project_id).map((p) => ({ label: t.sidebar.moveTo(p.name), onClick: () => { api(`/conversations/${c.id}/move`, 'POST', { project_id: p.id }).then(onChanged).catch(fail); } })),
    { type: 'divider' as const },
    { label: t.chat.archive, onClick: () => { api(`/conversations/${c.id}`, 'PATCH', { archived: true }).then(onChanged).catch(fail); } },
  ];
  return (
    <div className={`sidebar-conv${on ? ' on' : ''}`}>
      <button type="button" className="sidebar-conv-open" aria-current={on ? 'true' : undefined} title={title} onClick={onOpen}>
        <span className="sidebar-conv-title">{title}</span>
        {project && <span className="sidebar-conv-project">{project}</span>}
      </button>
      {c.busy && <span className="sidebar-busy" role="img" aria-label={t.sidebar.working} />}
      {c.mine && <DropdownMenu items={items} alignment="end" menuWidth={240} renderTrigger={(trigger) => <button {...trigger} type="button" className="sidebar-conv-menu" aria-label={t.sidebar.conversationMenu(title)}><NavIcon name="more" /></button>} />}
    </div>
  );
}

interface ProjectsProps { state: State; here: string; recent: RecentConversation[]; waitingBy: Record<string, number>; chatOn: SidebarProps['chatOn']; onProject: (id: string) => void; onConversation: (project: string, conversation: string) => void; onTask: (project: string, task: string) => void }
function Projects({ state, here, recent, waitingBy, chatOn, onProject, onConversation, onTask }: ProjectsProps) {
  const t = useT();
  const [open, setOpen] = useState<string[]>([]);
  const toggle = (id: string) => setOpen(open.includes(id) ? open.filter((x) => x !== id) : [...open, id]);
  return (
    <section className="sidebar-section" aria-label={t.sidebar.projects}>
      <h2 className="sidebar-title">{t.sidebar.projects}</h2>
      {state.projects.map((p) => {
        const running = state.tasks.filter((x) => x.project_id === p.id && x.status === 'running').length;
        const waiting = waitingBy[p.id] ?? 0;
        const expanded = open.includes(p.id);
        const epics = state.tasks.filter((x) => x.project_id === p.id && isEpic(x) && x.status !== 'done' && !x.archived);
        const talks = recent.filter((c) => c.project_id === p.id && c.messages > 0).slice(0, PER_PROJECT_SHOWN);
        return (
          <div key={p.id} className="sidebar-tree">
            <div className={`sidebar-project-row${p.id === here ? ' on' : ''}`}>
              <button type="button" className="sidebar-disclose" aria-expanded={expanded} aria-label={t.sidebar.expandProject(p.name)} onClick={() => toggle(p.id)}><NavIcon name={expanded ? 'down' : 'next'} /></button>
              <button type="button" className="sidebar-project-open" aria-current={p.id === here ? 'true' : undefined} title={p.name} onClick={() => onProject(p.id)}>
                <ProjectGlyph project={p} /><span className="sidebar-label">{p.name}</span>
              </button>
              <ProjectDots running={running} waiting={waiting} />
            </div>
            {expanded && (
              <div className="sidebar-branch">
                {talks.map((c) => <ConversationLeaf key={c.id} c={c} on={chatOn.conversation === c.id} onOpen={() => onConversation(p.id, c.id)} />)}
                {epics.length > 0 && <span className="sidebar-leaf-title">{t.sidebar.epics}</span>}
                {epics.map((e) => <EpicLeaf key={e.id} epic={e} onOpen={() => onTask(p.id, e.id)} />)}
                {!talks.length && !epics.length && <p className="sidebar-empty">{t.sidebar.noConversations}</p>}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

function ProjectDots({ running, waiting }: { running: number; waiting: number }) {
  const t = useT();
  return (
    <span className="sidebar-dots">
      {running > 0 && <span className="sidebar-dot running" role="img" aria-label={t.sidebar.running(running)} title={t.sidebar.running(running)} />}
      {waiting > 0 && <span className="sidebar-dot waiting" role="img" aria-label={t.sidebar.waiting(waiting)} title={t.sidebar.waiting(waiting)}>{waiting}</span>}
    </span>
  );
}

function ConversationLeaf({ c, on, onOpen }: { c: RecentConversation; on: boolean; onOpen: () => void }) {
  const t = useT();
  return (
    <button type="button" className={`sidebar-leaf${on ? ' on' : ''}`} onClick={onOpen} title={c.title}>
      <NavIcon name="chat" /><span className="sidebar-label">{c.title || t.sidebar.untitled}</span>
      {c.busy && <span className="sidebar-busy" role="img" aria-label={t.sidebar.working} />}
    </button>
  );
}

function EpicLeaf({ epic, onOpen }: { epic: Task; onOpen: () => void }) {
  return <button type="button" className="sidebar-leaf" onClick={onOpen} title={epic.title}><NavIcon name="rows" /><span className="sidebar-label">{epic.title}</span></button>;
}

export function WhereAgentsRun({ state }: { state: State }) {
  const t = useT();
  const places = state.places ?? [];
  const running = state.tasks.filter((x) => x.status === 'running');
  const local = { id: LOCAL_PLACE, name: t.sidebar.thisMachine, state: 'ok' };
  const shown = [local, ...places.filter((p) => p.id !== LOCAL_PLACE).map((p) => ({ id: p.id, name: p.name, state: p.state }))];
  const placeOf = (p: Project) => p.place_id || LOCAL_PLACE;
  return (
    <section className="sidebar-places" aria-label={t.sidebar.whereAgentsRun}>
      <h2 className="sidebar-title">{t.sidebar.whereAgentsRun}</h2>
      {shown.map((place) => {
        const all = state.projects.filter((p) => placeOf(p) === place.id).reduce((sum, p) => sum + p.slots, 0);
        const used = running.filter((x) => (x.placed_on || LOCAL_PLACE) === place.id).length;
        return (
          <div key={place.id} className="sidebar-place" title={t.sidebar.placeStates[place.state] ?? place.state}>
            <span className={`sidebar-health ${place.state}`} role="img" aria-label={t.sidebar.placeStates[place.state] ?? place.state} />
            <span className="sidebar-label">{place.name}</span>
            {all > 0 && <span className="sidebar-count">{t.sidebar.slotsUsed(used, all)}</span>}
          </div>
        );
      })}
    </section>
  );
}

import { Activity, StatusLine, WorkingDucks } from './StatusLine';
import type { LocalJob } from '../../../server/src/local/local.shared';
import { LOCAL_JOB_CHANGED, LOCAL_JOB_REMOVED, LOCAL_SERVER_CHANGED } from '../settings/localHooks';
import '../tasks/Release';
import '../flows/Triggers';
import '../flows/Webhooks';
import '../flows/DecisionGate';
import '../flows/Rules';
import { showTheme } from '../platform/theme';
import { PluginPage } from '../plugins/PluginPage';
import { PluginSlot } from '../platform/slots';
import { isPluginView, overriding, partOf, partView, tabOf, viewTitle } from '../platform/pluginViews';
import type { PageProps } from '../plugins/registry';
import { PluginActionsProvider } from '../tasks/taskActions';
import { exposePluginSdk } from '../plugins/sdk';
import { PictureViewer } from '../platform/PictureViewer';
import '../plugins/parts';
import { usePluginUi } from '../plugins/usePluginUi';
import { BootScreen } from './BootScreen';
import { ServerUnreachable } from '../settings/ServerUnreachable';
import { ScreenGuard } from './ScreenGuard';
import { HeldAction } from '../platform/held';
import { CHARTS_CHANGED } from '../review/charts';
import { MAP_CHANGED } from '../review/projectMap';
import { ReviewPage } from '../review/ReviewPage';
import { EvalsPage } from '../evals/EvalsPage';
import { WeekPage } from '../projects/WeekPage';
import { StatePage } from './StatePage';
import { PULLS_CHANGED, PullRequests } from '../projects/PullRequests';
import { GettingStarted } from './GettingStarted';
import { FirstRun } from './FirstRun';
import { NoProject } from './NoProject';
import { INTRO_AGAIN } from '../platform/SetupChecklist';
import type { Leave } from './FirstRun';
import { useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { AgentPointer, pointAt, POINTED } from '../platform/AgentPointer';
import type { PointKind, Pointed } from '../../../server/src/platform/pointer.shared';
import { placeOf, type DraftPlace, type DraftShown } from '../../../server/src/platform/draft.shared';
import { DraftCard, draftArrived, MissedNote, missReplay, replay, replayingAnswer, replaySkipped, watchMissed } from '../platform/drafts';
import { EnvironmentMarks } from '../projects/Environments';
import { FlowList } from '../flows/FlowList';
import { Agents } from '../agents/Agents';
import { flowEdited } from '../flows/agentEdits';
import { api, ASKS_CHANGED, emitChat, emitTaskEvent, setProducts, setServices, setStepTypes, type Notice, type Pipeline, type PluginShown, type Project, type State, type StreamedEntities, type Task, type TaskAction } from '../platform/api';
import { Board } from '../tasks/Board';
import { newRequestId } from '../platform/requestId';
import { ChatColumn } from '../chat/ChatColumn';
import { SNOOZES_CHANGED } from '../platform/snoozes';
import { LiveRefsProvider } from '../chat/LiveRefs';
import { viewLabels } from '../platform/viewLabels';
import { onChatLine } from '../platform/chatPlace';
import { LiveFeed } from './Live';
import { Mine } from './Mine';
import { RailWaits } from './WaitingForYou';
import { AcrossProjects } from './AcrossProjects';
import { isIconName, type IconName } from '../platform/icons';
import { Text } from '@astryxdesign/core/Text';
import { KeysHelp } from './KeysHelp';
import { Palette } from './Palette';
import { useClearOfBars } from './useClearOfBars';
import { useUndoKeys, type ToastAction } from './Undo';
import { unreadOf, useNotices, useTabSignal } from './Notices';
import { UpdateNotice } from './UpdateNotice';
import { emitPeople, Entrance, MeContext, Presence, useOwnPresence, useOwnWhereabouts, useSession, useWaitingPeople, type Session } from '../settings/People.ee';
import { ProjectsProvider } from '../platform/projectBadge';
import { INDEX_CHANGED } from '../knowledge/SearchIndex';
import { MemoryPage } from '../knowledge/Memory';
import { besidePlace, showTask, useRoute, SETTINGS_HOME, type Modal, type Place, type Route, type View } from '../platform/route';
import { isAcrossView, setAcross } from '../platform/across';
import { settingPart } from '../settings/settingsPlaces';
import { PANEL_VIEWS } from '../../../server/src/platform/screens.shared';
import { PanelBar, useFollow, useLayout, useTabs, type Layout } from './Shell';
import { sectionView } from '../../../server/src/platform/screens.shared';
import { deliver, received, type Shown, type StreamHandlers } from '../../../server/src/platform/stream.shared';
import { screenHeld } from '../platform/unsaved';
import { personBusy, personTouched } from '../platform/attention';
import { forSomeoneElse } from '../platform/forPerson';
import { currentDict, I18nProvider, useT, type Dict } from '../platform/i18n';
import { ProjectDialog } from '../projects/NewProject';
import { HostDialog, hostsView } from '../settings/HostOffer';
import { PipelineEditor } from '../flows/PipelineEditor';
import { CustomizePage, SettingsPage } from '../settings/Settings';
import { ConfirmHost } from '../platform/confirm';
import { TaskPanel } from '../tasks/TaskPanel';
import { Rail, setupStamp } from './Rail';
import { Sidebar, useSidebar, WhereAgentsRun } from './Sidebar';
import { askNewTask } from '../platform/newTask';
import { LIST, refreshList, refreshLists } from '../platform/lists';


const TOAST_MS = 12000;
const SHOW = 'duckdock-show';
const DRAFTED = 'duckdock-drafted';
function pointAtFlow(flow: Pipeline) {
  const first = flow.stages[0];
  if (first) window.dispatchEvent(new CustomEvent<Pointed>(POINTED, { detail: { project_id: '', person: null, kind: 'step', id: first.id, act: 'changes', item: flow.id } }));
}
const HOME: Partial<Record<PointKind, Pick<Shown, 'view' | 'section'>>> = { task: { view: 'board' }, agent: { view: 'agents' }, step: { view: 'pipelines' }, setting: { view: 'settings', section: 'project' } };
const homeOf = (at: Pick<Pointed, 'kind' | 'id'>): Pick<Shown, 'view' | 'section'> | undefined => { const view = at.kind === 'view' ? PANEL_VIEWS.find((one) => one === at.id) : undefined; return view ? { view } : HOME[at.kind]; };
const REPLAYED: Partial<Record<PointKind, (at: Pointed) => DraftPlace>> = { task: (at) => ({ view: 'board', task: at.id }), page: (at) => ({ view: 'memory', item: at.id }) };
const filled = (input: Record<string, unknown>) => Object.fromEntries(Object.entries(input).filter(([, value]) => value !== null && value !== undefined && value !== '' && !(Array.isArray(value) && !value.length)));
const didText = (words: Dict, at: Pointed) => {
  const title = at.input?.title;
  return words.app.agentDid(words.app.didActs[at.act] ?? at.act, typeof title === 'string' && title ? words.app.didTitled(title) : words.app.didKinds[at.kind] ?? at.kind);
};
const replayOf = (at: Pointed) => {
  const place = REPLAYED[at.kind]?.(at);
  return place && at.command && at.input ? { place, item: { command: at.command, title: '', input: filled(at.input), place, card: false, shows: null, change: null, shape: null, ref: null } } : null;
};
const announces = (name: string) => () => window.dispatchEvent(new Event(name));
function streamHandlers(setState: (change: (s: State | null) => State | null) => void, load: () => void): StreamHandlers<StreamedEntities> {
  return {
    state: load,
    task: ({ task }) => setState((s) => s && { ...s, tasks: [...s.tasks.filter((t) => t.id !== task.id), task] }),
    task_deleted: ({ id }) => setState((s) => s && { ...s, tasks: s.tasks.filter((t) => t.id !== id) }),
    event: ({ event }) => emitTaskEvent(event),
    auth: announces('duckdock-auth'),
    memory: (detail) => { void refreshList(LIST.memory); window.dispatchEvent(new CustomEvent('duckdock-memory', { detail })); },
    knowledge_index: announces(INDEX_CHANGED),
    charts: announces(CHARTS_CHANGED),
    map: announces(MAP_CHANGED),
    notice: ({ notice }) => window.dispatchEvent(new CustomEvent('duckdock-notice', { detail: notice })),
    notices: announces('duckdock-notices'),
    people: () => { void refreshList(LIST.people); emitPeople(); },
    show: (detail) => window.dispatchEvent(new CustomEvent<Shown>(SHOW, { detail })),
    point: (detail) => window.dispatchEvent(new CustomEvent<Pointed>(POINTED, { detail })),
    draft: (detail) => window.dispatchEvent(new CustomEvent<DraftShown>(DRAFTED, { detail })),
    conversations: () => { void refreshList(LIST.conversations); announces('duckdock-conversations')(); },
    chat: emitChat, chat_update: emitChat, chat_busy: emitChat, chat_queue: emitChat, chat_returned: emitChat, chat_aside: emitChat, chat_cleared: emitChat, chat_draft: emitChat, chat_question: emitChat, chat_step: () => {},
    here_line: () => {}, here_step: () => {}, here_busy: () => {}, here_live: () => {}, here_ask: () => {}, here_queue: () => {}, here_returned: () => {}, here_session: () => {},
    flow_edit: (edit) => { flowEdited(edit); pointAtFlow(edit.pipeline); load(); },
    pulls: () => { void refreshList(LIST.pullWaits); announces(PULLS_CHANGED)(); },
    snoozes: announces(SNOOZES_CHANGED),
    asks: () => { void refreshList(LIST.asks); announces(ASKS_CHANGED)(); },
    local_job: ({ job }) => window.dispatchEvent(new CustomEvent<LocalJob>(LOCAL_JOB_CHANGED, { detail: job })),
    local_job_removed: ({ id }) => window.dispatchEvent(new CustomEvent<string>(LOCAL_JOB_REMOVED, { detail: id })),
    local_server: () => window.dispatchEvent(new Event(LOCAL_SERVER_CHANGED)),
    improve: () => { void refreshList(LIST.improvements); void refreshList(LIST.checks); void refreshList(LIST.problems); },
  };
}
type Go = (change: Partial<Route>, replace?: boolean) => void;
type Notify = (text: string, act?: () => void, action?: ToastAction) => void;
function useServerTheme(state: State | null) {
  const theme = state?.theme;
  useEffect(() => { if (theme) showTheme(theme); }, [theme]);
}
interface ToastNow { text: string; act?: (() => void) | undefined; action?: ToastAction | undefined; at: number }
interface Stay { onMouseEnter: () => void; onMouseLeave: () => void; onFocus: () => void; onBlur: () => void }
function ToastShown({ toast, stay, close }: { toast: ToastNow; stay: Stay; close: () => void }) {
  const box = useClearOfBars<HTMLDivElement>();
  const button = useClearOfBars<HTMLButtonElement>();
  const { action } = toast;
  return action
    ? <div ref={box} className="toast toast-action" role="status" {...stay}><span>{toast.text}</span><Button size="sm" variant="ghost" label={action.label} onClick={() => { action.run(); close(); }} /></div>
    : <button ref={button} className="toast" {...stay} onClick={() => { toast.act?.(); close(); }}>{toast.text}</button>;
}
function useToast() {
  const [toast, setToast] = useState<ToastNow | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const goLater = useCallback(() => { clearTimeout(timer.current); timer.current = setTimeout(() => setToast(null), TOAST_MS); }, []);
  const notify: Notify = useCallback((text, act, action) => { setToast({ text, act, action, at: Date.now() }); goLater(); }, [goLater]);
  if (!toast) return { notify, notes: <MissedNote /> };
  const stay = { onMouseEnter: () => clearTimeout(timer.current), onMouseLeave: goLater, onFocus: () => clearTimeout(timer.current), onBlur: goLater };
  return { notify, notes: <ToastShown key={toast.at} toast={toast} stay={stay} close={() => setToast(null)} /> };
}
function placeNotes(notes: ReactNode, chatOnly: boolean, intro: boolean): { panel: ReactNode; screen: ReactNode } {
  if (!intro && !chatOnly) return { panel: notes, screen: null };
  return { panel: null, screen: <div className={`notes${intro ? '' : ' over-chat'}`}>{notes}</div> };
}

const NO_PLUGINS: PluginShown[] = [];
function usePlugins(plugins: PluginShown[], notify: Notify) {
  useEffect(() => { exposePluginSdk(notify); }, [notify]);
  usePluginUi(plugins);
}

function useServerState(signedIn: boolean, notify: Notify, reloadSession: () => Promise<void>) {
  const [state, setState] = useState<State | null>(null);
  const [online, setOnline] = useState(true);
  const load = useCallback(() => api<State>('/state').then(setState).catch((e) => notify(e.message)), [notify]);
  if (state) setStepTypes(state.step_types ?? []);
  if (state) setServices(state.services ?? []);
  if (state) setProducts(state.products ?? []);

  useEffect(() => {
    if (!signedIn) return undefined;
    const es = new EventSource('/api/stream');
    const handlers = streamHandlers(setState, () => void load());
    es.onmessage = (m) => {
      const event = received<StreamedEntities>(JSON.parse(m.data));
      if (event) deliver(handlers, event);
    };
    let opened = false;
    es.onopen = () => {
      setOnline(true); void load(); window.dispatchEvent(new Event('duckdock-online'));
      if (opened) void refreshLists();
      opened = true;
    };
    es.onerror = () => { setOnline(false); void reloadSession(); };
    return () => es.close();
  }, [load, signedIn, reloadSession]);
  return { state, load, online };
}

const WORK_AREA = '.work-area';

function shownPlace(shown: Shown, current: string | undefined): Partial<Route> {
  const elsewhere = !!shown.project_id && !!current && shown.project_id !== current;
  const place = { view: shown.view, task: shown.task, ...(shown.section ? { section: shown.section } : {}), ...(shown.item ? { item: shown.item } : {}) };
  if (elsewhere && shown.task) return besidePlace(shown.task);
  if (elsewhere && isAcrossView(shown.view)) { setAcross(shown.view, true); return place; }
  return { ...(shown.project_id ? { project: shown.project_id } : {}), ...place };
}
const DRAWER_SHOWN = '';

function usePanelLayout(openTask: string | null) {
  const [layout, setLayout] = useLayout();
  const withPanel = () => { if (layout === 'chat') setLayout('split'); };
  const onTaskOpened = useEffectEvent(withPanel);
  useEffect(() => { if (openTask) onTaskOpened(); }, [openTask]);
  const withChat = useEffectEvent(() => { if (layout === 'panel') setLayout('split'); });
  useEffect(() => onChatLine(() => withChat()), []);
  return { layout, setLayout, withPanel };
}

function useAgentShows(me: string | null, open: (shown: Shown) => void, notify: Notify, withPanel: () => void): [boolean, (on: boolean) => void] {
  const [follow, setFollow] = useFollow();
  const onShow = useEffectEvent((shown: Shown) => {
    if (forSomeoneElse(shown.person, me)) return;
    const words = currentDict();
    if (follow && !screenHeld() && !personBusy(WORK_AREA)) pointAt({ kind: shown.task ? 'task' : 'view', id: shown.task ?? shown.view, act: 'opens', shownFirst: true, go: () => open(shown), ...(shown.task ? {} : { text: words.pointer.opens(words.chat.agent, viewLabels(words)[shown.view]) }) });
    else notify(words.app.agentShows(viewLabels(words)[shown.view]), () => open(shown));
  });
  const onPoint = useEffectEvent((at: Pointed) => {
    if (forSomeoneElse(at.person, me) || at.saved) return;
    const free = follow && !screenHeld() && !personBusy(WORK_AREA);
    const words = currentDict();
    const replayed = replayOf(at);
    if (replayed) {
      const { answers } = at;
      if (answers !== undefined && replaySkipped(answers)) return;
      const { place } = replayed;
      const opens = () => pointAt({ kind: 'view', id: place.view, act: 'opens', shownFirst: true, go: () => open({ project_id: at.project_id, person: at.person, task: place.task ?? null, view: place.view, ...(place.item ? { item: place.item } : {}) }), text: words.pointer.opens(words.chat.agent, viewLabels(words)[place.view]) });
      if (answers !== undefined && follow && (free || replayingAnswer(answers))) replay(at.project_id, replayed.item, opens, answers);
      else { const count = missReplay(at.project_id, replayed.item, opens); notify(count > 1 ? words.app.agentDidMany(count) : didText(words, at), watchMissed); }
      return;
    }
    const home = homeOf(at);
    const item = at.kind === 'setting' ? settingPart(at.id) ?? null : at.item;
    const go = home ? () => open({ project_id: at.project_id, person: at.person, task: null, ...home, ...(item ? { item } : {}) }) : undefined;
    if (free) pointAt({ kind: at.kind, id: at.id, act: at.act, ...(go ? { go } : {}) });
    else notify(didText(words, at), go);
  });
  const onDraft = useEffectEvent((shown: DraftShown) => {
    if (forSomeoneElse(shown.person, me)) return;
    const free = follow && !screenHeld() && !personBusy(WORK_AREA);
    draftArrived(shown, free);
    const place = shown.draft ? placeOf(shown.draft) : null;
    if (!shown.draft) return;
    if (!place) { withPanel(); return; }
    const words = currentDict();
    const go = () => open({ project_id: shown.project_id, person: shown.person, task: null, ...place });
    if (free) pointAt({ kind: 'view', id: place.view, act: 'opens', shownFirst: true, go, text: words.pointer.opens(words.chat.agent, viewLabels(words)[place.view]) });
    else notify(words.drafts.shows(words.chat.agent), go);
  });
  useEffect(() => {
    const shows = (e: Event) => onShow((e as CustomEvent<Shown>).detail);
    const points = (e: Event) => onPoint((e as CustomEvent<Pointed>).detail);
    const drafts = (e: Event) => onDraft((e as CustomEvent<DraftShown>).detail);
    window.addEventListener(SHOW, shows);
    window.addEventListener(POINTED, points);
    window.addEventListener(DRAFTED, drafts);
    return () => { window.removeEventListener(SHOW, shows); window.removeEventListener(POINTED, points); window.removeEventListener(DRAFTED, drafts); };
  }, []);
  return [follow, setFollow];
}

function useIntro(state: State | null, project: Project | undefined, go: Go, setLayout: (next: Layout) => void) {
  const [left, setLeft] = useState(false);
  const again = useCallback(() => setLeft(false), []);
  useEffect(() => { window.addEventListener(INTRO_AGAIN, again); return () => window.removeEventListener(INTRO_AGAIN, again); }, [again]);
  const open = !!state && !left && !state.setup_later;
  const leave = (how: Leave) => { setLeft(true); if (how.chat) setLayout('split'); go({ ...(how.project ? { project: how.project } : {}), view: how.view, task: how.task ?? null }); };
  const stage = (shell: ReactNode, intro: ReactNode) => (open ? intro : shell);
  return { open, leave, again, stage };
}

function useProject(state: State | null, route: Route, go: Go): { project: Project | undefined; tasks: Task[] } {
  const projectId = route.project ?? localStorage.getItem('duckdock.project');
  const project = state ? state.projects.find((p) => p.id === projectId) ?? state.projects[0] : undefined;
  const currentId = project?.id;
  useEffect(() => { if (currentId && route.project !== currentId) go({ project: currentId }, true); }, [currentId, route.project, go]);
  return { project, tasks: state && project ? state.tasks.filter((t) => t.project_id === project.id) : [] };
}

const whereOf = (route: Route) => (route.project ? { project_id: route.project, view: route.view, task: route.task ?? null } : null);
const runningBy = (tasks: Task[]): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const one of tasks) if (one.status === 'running' && one.author) counts[one.author] = (counts[one.author] ?? 0) + 1;
  return counts;
};

function usePerson(session: Session | null, where: { project_id: string; view: string; task: string | null } | null) {
  useOwnPresence(!!session?.person);
  useOwnWhereabouts(!!session?.person, where);
  const waitingPeople = useWaitingPeople(session?.manage === true && session.signed_in);
  return { me: session?.person?.id ?? null, signedIn: session?.signed_in === true, waitingPeople };
}

const railWaits = (project: Project | undefined, tasks: Task[], me: string | null) => (project ? <RailWaits tasks={tasks} me={me} projectId={project.id} /> : null);
const NO_ACTIONS: TaskAction[] = [];
const REPORT_NOTICES: string[] = ['budget', 'digest'];
const actionsOf = (state: State): TaskAction[] => state.task_actions ?? NO_ACTIONS;

interface Gate { session: Session | null; unreachable: boolean; loaded: boolean; retry: () => Promise<void>; onIn: () => void }
function gateScreen({ session, unreachable, loaded, retry, onIn }: Gate): ReactNode {
  if (unreachable && !session?.signed_in) return <ServerUnreachable onRetry={retry} />;
  if (session && !session.signed_in) return <Entrance session={session} onIn={onIn} />;
  return loaded && session ? null : <BootScreen />;
}

interface NavigationActs {
  go: Go; setLayout: (next: Layout) => void; setView: (view: View) => void; openSettings: (section: Place) => void; selectProject: (id: string) => void;
  openNotice: (notice: Notice) => void; openConversation: (project: string, conversation: string | null) => void; onExpand: (open: boolean) => void; addProject: () => void; toBoard: (project: string) => void;
}
interface NavigationProps {
  state: State; project: Project | undefined; tasks: Task[]; view: View; me: string | null; session: Session; layout: Layout | null; notices: Notice[]; waitingPeople: number;
  expanded: boolean; chatOn: { project: string; conversation: string | null }; notify: Notify; act: NavigationActs;
}
function Navigation({ state, project, tasks, view, me, session, layout, notices, waitingPeople, expanded, chatOn, notify, act }: NavigationProps) {
  const onView = (id: View) => (id === 'customize' ? act.openSettings('services') : act.setView(id));
  const waits = railWaits(project, tasks, me);
  const activity = project ? <WhereAgentsRun state={state} activity={<Activity className="sidebar-row activity-row" placement="end" project={project} state={state} tasks={tasks} onOpen={(id) => act.go({ view: 'board', task: id })} onCommands={() => act.openSettings('project')} notify={notify} />} /> : null;
  const sidebar = (bottom: ReactNode) => project && (
    <Sidebar
      state={state} project={project} view={view} me={me} chatOn={chatOn} waits={waits} bottom={bottom} notify={notify}
      onView={onView} onBoard={act.toBoard} onAddProject={act.addProject} onNewTask={() => { askNewTask(''); act.setView('board'); }} onConversation={act.openConversation} onCollapse={() => act.onExpand(false)}
    />
  );
  return (
    <Rail
      state={state} project={project} view={view} counts={{ live: tasks.filter((x) => x.status === 'running').length }} layout={layout} onLayout={act.setLayout}
      notices={notices} waitingPeople={waitingPeople} onNotice={act.openNotice} onProject={act.selectProject} onAddProject={act.addProject} onSettings={act.openSettings}
      onView={onView} waits={waits} activity={activity} person={session.person?.name ?? ''} expanded={expanded} onExpand={act.onExpand} sidebar={sidebar}
    />
  );
}

const unlessSidebar = (sidebarOpen: boolean, node: ReactNode): ReactNode => (sidebarOpen ? null : node);

interface ChatAt { project: string; conversation: string | null; from: string | undefined }
function useChatPlace(project: Project | undefined, state: State | null, layout: Layout, setLayout: (next: Layout) => void, notify: Notify) {
  const [opened, setAt] = useState<ChatAt | null>(null);
  const at = opened && opened.from === project?.id ? opened : null;
  const chatProject = (at && state?.projects.find((p) => p.id === at.project)) || project;
  const open = (projectId: string, conversation: string | null) => {
    const shown = () => { setAt({ project: projectId, conversation, from: project?.id }); if (layout === 'panel') setLayout('split'); };
    if (!conversation) { shown(); return; }
    api(`/projects/${projectId}/conversations/${conversation}/open`, 'POST').then(shown).catch((e: Error) => notify(e.message));
  };
  const chatTasks = chatProject && state ? state.tasks.filter((x) => x.project_id === chatProject.id && !x.archived) : [];
  return { chatProject, chatTasks, chatOn: { project: chatProject?.id ?? '', conversation: at?.conversation ?? null }, openConversation: open, resetChat: () => setAt(null) };
}

export function App() {
  const [route, go] = useRoute();
  const { view, modal, task: openTask } = route;
  const { notify, notes } = useToast();
  const [session, reloadSession, unreachable] = useSession();
  const { me, signedIn, waitingPeople } = usePerson(session, whereOf(route));
  const { state, load, online } = useServerState(signedIn, notify, reloadSession);
  useServerTheme(state);
  const t = currentDict();
  const { project, tasks } = useProject(state, route, go);
  const setModal = (next: Modal) => go({ modal: next });
  const { layout, setLayout, withPanel } = usePanelLayout(openTask);
  const setView = (next: View) => { withPanel(); go({ view: next, task: null }); };
  const openSettings = (section: Place) => { withPanel(); go({ view: section === SETTINGS_HOME ? 'settings' : sectionView(section), section, item: null, task: null }); };
  const [tabs, closeTab] = useTabs(project?.id, view);
  const openNotice = (notice: Notice) => (notice.task_id ? showTask(notice.project_id, notice.task_id) : go({ ...(notice.project_id ? { project: notice.project_id } : {}), view: REPORT_NOTICES.includes(notice.kind) ? 'week' : 'mine', task: null }));
  const notices = useNotices(me, openNotice, (n) => `${t.notices.kinds[n.kind] ?? n.kind}: ${n.title}`);
  useTabSignal(unreadOf(notices).length);
  usePlugins(state?.plugins ?? NO_PLUGINS, notify);
  const intro = useIntro(state, project, go, setLayout);
  useUndoKeys(notify, !intro.open);
  const [sidebarOpen, setSidebarOpen] = useSidebar();
  const { chatProject, chatTasks, chatOn, openConversation, resetChat } = useChatPlace(project, state, layout, setLayout, notify);
  const [follow, setFollow] = useAgentShows(me, (shown) => { withPanel(); go(shownPlace(shown, project?.id)); }, notify, withPanel);

  const gate = gateScreen({ session, unreachable, loaded: state !== null, retry: reloadSession, onIn: () => { void reloadSession(); void load(); } });
  if (gate || !state || !session) return <I18nProvider>{gate}</I18nProvider>;

  const selectProject = (id: string) => { localStorage.setItem('duckdock.project', id); resetChat(); go({ project: id, task: null, modal: null }); };
  const openMade = (id: string) => load().then(() => selectProject(id));
  const side = project ? layout : null;
  const chatOnly = side === 'chat';
  const placed = placeNotes(notes, chatOnly, intro.open);
  const shutTab = (closed: View) => { const left = closeTab(closed); const next = left.at(-1); if (closed === view && next) go({ view: next, task: null }); };
  const introView = <FirstRun state={state} project={project} onCreated={(id) => void openMade(id)} onLeave={intro.leave} notify={notify} />;
  const acrossShown = unlessSidebar(sidebarOpen, <AcrossProjects state={state} me={me} onOpen={(id, next) => { localStorage.setItem('duckdock.project', id); withPanel(); go({ project: id, view: next, task: null, modal: null }); }} />);

  return (
    <I18nProvider>
      <PluginActionsProvider value={actionsOf(state)}>
      <MeContext.Provider value={me}>
      <ProjectsProvider value={state.projects}>
      <LiveRefsProvider project={project} tasks={tasks} notify={notify}>
      <ConfirmHost />
      <div className="app">
        {!online && <div className="offline" role="alert">{t.app.offline(<code>duckdock server start</code>)}</div>}

        <div className="frame">
        {!intro.open && <Navigation
          state={state} project={project} tasks={tasks} view={view} me={me} session={session} layout={side} notices={notices} waitingPeople={waitingPeople} expanded={sidebarOpen} chatOn={chatOn} notify={notify}
          act={{ go, setLayout, setView, openSettings, selectProject, openNotice, openConversation, onExpand: setSidebarOpen, addProject: () => setModal('project'), toBoard: (id) => { localStorage.setItem('duckdock.project', id); resetChat(); withPanel(); go({ project: id, view: 'board', task: null, modal: null }); } }}
        />}
        {intro.stage(<div className={`shell${chatOnly ? ' only-chat' : ''}`}>
        {chatProject && side && side !== 'panel' && <ChatColumn canStart={!sidebarOpen} me={me} project={chatProject} state={state} tasks={chatTasks} onSettings={openSettings} notify={notify} across={chatOnly ? acrossShown : undefined} footer={(controls) => <><WorkingDucks state={state} tasks={chatTasks} onOpen={(id) => go({ view: 'board', task: id })} /><StatusLine project={chatProject} state={state} notify={notify}>{controls}</StatusLine></>} onPanel={chatOnly ? () => setLayout('split') : undefined} onHide={chatOnly ? undefined : () => setLayout('panel')} />}
        {!chatOnly && (
          <Panel across={acrossShown} notes={placed.panel} state={state} project={project} layout={side} onLayout={setLayout} tabs={tabs} view={view} onPick={setView} onClose={shutTab} follow={follow} onFollow={setFollow} notify={notify}>
            <ScreenGuard key={`${route.view}:${route.section ?? ''}`} words={t.app.fallen}>
              <Screen state={state} project={project} tasks={tasks} route={route} go={go} session={session} notify={notify} onSession={() => { void reloadSession(); void load(); }} onView={setView} onAsk={() => setLayout('split')} onAddProject={() => setModal('project')} onIntro={intro.again} />
            </ScreenGuard>
          </Panel>
        )}
        </div>, introView)}
        </div>

        {modal === 'project' && <ProjectDialog connections={state.service_connections} hosts={hostsView(state.service_connections, notify)} notify={notify} onClose={() => setModal(null)} onCreated={() => undefined} onDone={(id) => { void openMade(id).then(() => { if (layout === 'panel') setLayout('split'); }); }} />}
        <AgentPointer />
        <KeysHelp />
        <Palette state={state} project={project} onPlace={withPanel} notify={notify} />
        <HeldAction tasks={state.tasks} notify={notify} />
        <PluginSlot name="overlay" />
        <PictureViewer />
        <UpdateNotice preferences={state.desktop_updates} />
        {placed.screen}
      </div>
      </LiveRefsProvider>
      </ProjectsProvider>
      </MeContext.Provider>
      </PluginActionsProvider>
    </I18nProvider>
  );
}

interface PanelProps {
  state: State; project: Project | undefined; layout: Layout | null; onLayout: (next: Layout) => void;
  tabs: View[]; view: View; onPick: (view: View) => void; onClose: (view: View) => void; follow: boolean; onFollow: (on: boolean) => void;
  notify: Notify; notes: ReactNode; children: ReactNode; across: ReactNode;
}
function Panel({ across, state, project, layout, onLayout, tabs, view, onPick, onClose, follow, onFollow, notify, notes, children }: PanelProps) {
  const t = useT();
  const labels = viewLabels(t);
  const label = (v: View) => (isPluginView(v) ? viewTitle(state.plugins ?? [], v) : labels[v]);
  const iconOf = (v: View): IconName | undefined => { const icon = isPluginView(v) ? tabOf(state.plugins ?? [], v)?.tab.icon : v; return isIconName(icon) ? icon : undefined; };
  return (
    <div className="shell-main">
      {project && layout && (
        <PanelBar follow={follow} onFollow={onFollow} layout={layout} onLayout={onLayout} tabs={tabs} view={view} label={label} iconOf={iconOf} onPick={onPick} onClose={onClose}>
          {across}
          <PluginSlot name="header-right" />
          {layout === 'panel' && <EnvironmentMarks state={state} project={project} notify={notify} />}
          <Presence running={runningBy(state.tasks)} viewName={(v) => { const known = PANEL_VIEWS.find((one) => one === v); return known ? labels[known] : isPluginView(v) ? viewTitle(state.plugins ?? [], v) : v; }} />
        </PanelBar>
      )}
      <div className="panel-body work-area" onPointerDownCapture={personTouched} onKeyDownCapture={personTouched} onWheelCapture={personTouched}><PluginSlot name={`${view}:top`} /><DraftCard state={state} notify={notify} />{children}<PluginSlot name={`${view}:bottom`} /></div>
      {notes}
    </div>
  );
}

const OF_PROJECT: View[] = ['state', 'memory', 'review', 'week', 'pulls', 'evals'];
function ProjectScreen({ project, tasks, state, route, go, notify }: { project: Project; tasks: Task[]; state: State; route: Route; go: Go; notify: Notify }) {
  const { view } = route;
  if (view === 'state') return <StatePage key={project.id} project={project} tasks={tasks} state={state} onOpenTask={(id) => go({ view: 'board', task: id })} notify={notify} />;
  if (view === 'week') return <WeekPage key={project.id} project={project} onOpenTask={(id) => go({ view: 'mine', task: id })} notify={notify} />;
  if (view === 'evals') return <EvalsPage key={project.id} project={project} state={state} shown={route.item} onShow={(item) => go({ item })} onOpenTask={(id) => go({ view: 'mine', task: id })} notify={notify} />;
  if (view === 'memory') return <MemoryPage key={project.id} project={project} onOpenTask={(id) => go({ view: 'mine', task: id })} notify={notify} />;
  if (view === 'pulls') return <PullRequests key={project.id} project={project} tasks={tasks} connect={(onClose) => <HostDialog service="github" site="" own={false} onClose={onClose} notify={notify} />} onOpenTask={(id) => go({ view: 'board', task: id })} notify={notify} />;
  return <ReviewPage key={project.id} project={project} tasks={tasks} onOpenTask={(id) => go({ view: 'mine', task: id })} onOpenFile={(file) => go({ view: 'code', file })} onOpenPage={(id) => go({ view: 'memory', item: id })} notify={notify} />;
}

interface ScreenProps {
  state: State; project: Project | undefined; tasks: Task[]; route: Route; go: Go; session: Session; notify: Notify;
   onSession: () => void; onView: (view: View) => void; onAsk: () => void; onAddProject: () => void; onIntro: () => void;
}
function pluginScreen(plugins: PluginShown[], view: View, page: PageProps, gone: string): ReactNode {
  const part = partView(view);
  const owner = overriding(plugins, view) ?? (part ? partOf(plugins, part) : isPluginView(view) ? tabOf(plugins, view)?.plugin : undefined);
  if (owner) return <PluginPage key={`${owner}:${page.project?.id ?? ''}`} plugin={owner} page={page} />;
  return part || isPluginView(view) ? <div className="plugin-page-note"><Text color="secondary">{gone}</Text></div> : null;
}

function Screen({ state, project, tasks, route, go, session, notify, onSession, onView, onAsk, onAddProject, onIntro }: ScreenProps) {
  const { view } = route;
  const t = useT();
  const plugged = pluginScreen(state.plugins ?? [], view, { state, project, tasks, file: route.file, onFile: (file) => go({ file }, true), copy: route.copy, onCopy: (copy) => go({ copy, file: null }, true), notify }, t.plugins.viewGone);
  if (plugged) return plugged;
  const own = project && <ProjectScreen project={project} tasks={tasks} state={state} route={route} go={go} notify={notify} />;
  if (own && OF_PROJECT.includes(view)) return own;
  if (view === 'customize') return <CustomizePage state={state} project={project} section={route.section} item={route.item} onItem={(item) => go({ item })} notify={notify} />;
  if (view === 'settings') {
    return (
      <SettingsPage
        state={state} project={project} section={route.section} item={route.item}
        session={session} onSession={onSession}
        onOpen={(section, item) => go({ section, item })} onProject={(id) => { localStorage.setItem('duckdock.project', id); go({ project: id, section: 'project', task: null }); }} onClose={() => onView('mine')} notify={notify}
      />
    );
  }
  if (view === 'live' && project) return <LiveFeed running={tasks.filter((t) => t.status === 'running')} tasks={tasks} onMine={() => go({ view: 'mine' })} onBoard={() => go({ view: 'board' })} slots={project.slots} state={state} onOpen={(id) => go({ view: 'board', task: id })} notify={notify} />;
  const askLead = project ? (text: string) => { onAsk(); api(`/projects/${project.id}/chat`, 'POST', { text, request_id: newRequestId() }).catch((e: Error) => notify(e.message)); } : undefined;
  if (view === 'agents') return <Agents state={state} tasks={tasks} projectId={project?.id} onAsk={askLead} picked={route.item} onPick={(id) => go({ item: id })} onOpenTask={(id) => go({ view: 'board', task: id })} onOpenFlow={(flow, from) => go({ view: 'pipelines', item: flow, back: from, task: null })} notify={notify} />;
  if (view === 'pipelines' && !route.item) return <FlowList onAsk={askLead} state={state} project={project} onOpen={(id) => go({ item: id })} />;
  if (view === 'pipelines') return <PipelineEditor key={route.item ?? ''} state={state} project={project} flow={route.item} run={route.run} onRun={(run) => go({ run })} back={route.back} onClose={() => (route.back ? window.history.back() : go({ item: null, run: null }))} notify={notify} />;
  const setup = <GettingStarted stamp={setupStamp(state)} onAddProject={onAddProject} onSettings={(section) => go({ view: sectionView(section), section })} onKnowledge={() => go({ view: 'memory' })} onIntro={onIntro} notify={notify} />;
  if (project) return <Work before={setup} board={view === 'board'} project={project} tasks={tasks} state={state} openTask={route.task} me={session.person?.id ?? null} onOpen={(id) => go({ task: id })} onAsk={askLead} notify={notify} />;
  return <NoProject state={state} onAddProject={onAddProject} onSettings={(section) => go({ view: sectionView(section), section, item: null })} onSettingsHome={() => go({ view: 'settings', section: SETTINGS_HOME, item: null })} onAgents={() => onView('agents')} />;
}


interface WorkProps {
   before: ReactNode; board: boolean; project: Project; tasks: Task[]; state: State; openTask: string | null; me: string | null;
  onOpen: (id: string | null) => void; notify: Notify; onAsk?: (text: string) => void;
}
function Work({ before, board, project, tasks, state, openTask, me, onOpen, notify, onAsk }: WorkProps) {
  const task = state.tasks.find((t) => t.id === openTask);
  const [drawerCameWith, setDrawerCameWith] = useState<string | null>(null);
  if (!task && drawerCameWith !== null) setDrawerCameWith(null);
  if (task && drawerCameWith === null) setDrawerCameWith(task.id);
  return (
    <div className="work">
      {board
        ? <Board project={project} tasks={tasks} state={state} openTask={openTask} onOpen={onOpen} notify={notify} onAsk={onAsk} />
        : <Mine before={before} projectId={project.id} tasks={tasks.filter((x) => !x.archived)} state={state} openTask={openTask} me={me} onOpen={onOpen} notify={notify} />}
      {task && <TaskPanel key={task.id} task={task} project={state.projects.find((one) => one.id === task.project_id) ?? project} state={state} arriving={drawerCameWith === task.id} onArrived={() => setDrawerCameWith(DRAWER_SHOWN)} onOpen={onOpen} onClose={() => onOpen(null)} notify={notify} />}
    </div>
  );
}

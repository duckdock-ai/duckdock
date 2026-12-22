import { isPluginView, type PluginView } from './pluginViews';
import { useCallback, useEffect, useState } from 'react';
import { onShowFile } from './FileRef';
import { SECTIONS, extensionOf, sectionView, type PanelView, type Section } from '../../../server/src/platform/screens.shared';
import { PERMISSIONS_PLACE } from '../../../server/src/flows/askReason.shared';
import { HOME_VIEW, VIEW_QUERY, viewInQuery, viewNamed } from './viewAddress';

export type { Section };
export const SETTINGS_HOME = 'home';
export type Place = Section | typeof SETTINGS_HOME;
export type View = PanelView | PluginView;
export type Modal = 'project' | null;
export interface Route {
  project: string | null; view: View; task: string | null; modal: Modal; section: Place;
  item: string | null;
  run: string | null;
  file: string | null;
  copy: string | null;
  back: string | null;
}

const VIEWS: View[] = ['mine', 'state', 'week', 'live', 'board', 'pipelines', 'agents', 'memory', 'review', 'pulls', 'evals', 'code'];
const FILE_VIEW: View = 'code';
const PAGE_VIEW: View = 'memory';
const PAGE = 'page';
const MODALS: Modal[] = ['project'];
const PROJECT = 'project';
const SCOPE = { project: 'p', settings: 'settings', customize: 'customize' } as const;
const WITH_ITEM: View[] = ['agents', 'pipelines', 'settings', 'customize', 'evals'];
const TASK_VIEW: View = 'board';
const RUN_VIEW: View = 'pipelines';
const TASK_VIEWS: View[] = ['mine', TASK_VIEW];
const opensTasks = (view: View) => TASK_VIEWS.includes(view);

const backOf = (): string | null => { const state: unknown = window.history.state; return state && typeof state === 'object' && 'back' in state && typeof state.back === 'string' ? state.back : null; };

const placeOf = (segment: string | undefined): Place => SECTIONS.find((section) => section === segment) ?? SETTINGS_HOME;

function viewOf(segment: string | undefined): View {
  const named = segment ? decodeURIComponent(segment) : '';
  if (isPluginView(named)) return named;
  return VIEWS.find((view) => view === named) ?? HOME_VIEW;
}

function parse(): Route {
  const { pathname, search } = window.location;
  const [, scope, project] = pathname.split('/');
  const settings = scope === SCOPE.settings;
  const customize = scope === SCOPE.customize;
  const query = new URLSearchParams(search);
  const open = query.get('open') as Modal;
  return {
    project: scope === SCOPE.project && project ? decodeURIComponent(project) : query.get(PROJECT),
    view: settings ? 'settings' : customize ? 'customize' : viewOf(viewNamed(pathname, search)),
    task: query.get('task'),
    item: query.get('id') ?? query.get(PAGE),
    run: query.get('run'),
    file: query.get('file'),
    copy: query.get('copy'),
    back: backOf(),
    modal: MODALS.includes(open) ? open : null,
    section: customize ? extensionOf(project) : settings ? placeOf(project) : 'project',
  };
}

function itemQuery(r: Route, query: URLSearchParams) {
  if (r.item && WITH_ITEM.includes(r.view)) query.set('id', r.item);
  if (r.item && r.view === PAGE_VIEW) query.set(PAGE, r.item);
  if (r.run && r.item && r.view === RUN_VIEW) query.set('run', r.run);
  if (r.file && r.view === FILE_VIEW) query.set('file', r.file);
  if (r.copy && r.view === FILE_VIEW) query.set('copy', r.copy);
}

function format(r: Route): string {
  const query = new URLSearchParams();
  if (r.task && r.view !== 'settings' && r.view !== 'customize') query.set('task', r.task);
  itemQuery(r, query);
  if (r.modal) query.set('open', r.modal);
  if (r.project && (r.view === 'settings' || r.view === 'customize')) query.set(PROJECT, r.project);
  if (viewInQuery(r.project, r.view)) query.set(VIEW_QUERY, r.view);
  const tail = query.size ? `?${query}` : '';
  if (r.view === 'settings') return `/${SCOPE.settings}/${r.section}${tail}`;
  if (r.view === 'customize') return `/${SCOPE.customize}/${extensionOf(r.section)}${tail}`;
  return `${r.project ? `/${SCOPE.project}/${encodeURIComponent(r.project)}/${encodeURIComponent(r.view)}` : '/'}${tail}`;
}

export const lookingAt = (): Pick<Route, 'view' | 'task' | 'item'> & { page: string | null } => { const { view, task, item } = parse(); return { view, task, item, page: new URLSearchParams(window.location.search).get('page') }; };
export const ROUTE_CHANGED = 'duckdock-route';
export const routeChanged = () => window.dispatchEvent(new Event(ROUTE_CHANGED));

const SHOW_PLACE = 'duckdock-show-place';
const showPlace = (place: Partial<Route>) => window.dispatchEvent(new CustomEvent(SHOW_PLACE, { detail: place }));
export const besidePlace = (task: string): Partial<Route> => ({ task, ...(opensTasks(parse().view) ? {} : { view: TASK_VIEW }) });
export const showTaskBeside = (task: string) => showPlace(besidePlace(task));
export const showProjectView = (project: string, view: View) => showPlace({ project, view, task: null });
export const showProject = (project: string) => showPlace({ project, task: null, item: null });
export const showTask = (project: string, task: string) => showPlace({ ...(parse().project ? {} : { project }), ...besidePlace(task) });
export const showSection = (section: Section) => showPlace({ view: sectionView(section), section, item: null });
export const showSettingsHome = () => showPlace({ view: 'settings', section: SETTINGS_HOME, item: null });
export const showSettingsPlace = (section: Section, part: string | null) => showPlace({ view: sectionView(section), section, item: part });
export const showRule = (project: string, rule: string | null) => showPlace({ view: sectionView(PERMISSIONS_PLACE), section: PERMISSIONS_PLACE, project, item: rule });
export const showProjectSettings = (project: string) => showPlace({ view: 'settings', section: 'project', project, item: null });
export const showPage = (project: string, page: string) => showPlace({ project, view: PAGE_VIEW, item: page, task: null });
export const showView = (view: View, item?: string) => showPlace({ view, ...(item ? { item } : {}), ...(parse().project ? { project: parse().project } : {}) });
export const showEvalRun = (project: string, run: string) => showPlace({ project, view: 'evals', item: run, task: null });
export const showPipeline = (id: string, run?: string) => showPlace({ view: RUN_VIEW, item: id, run: run ?? null, task: null, ...(parse().project ? { project: parse().project } : {}) });

export function useRoute(): [Route, (change: Partial<Route>, replace?: boolean) => void] {
  const [route, setRoute] = useState(parse);
  const go = useCallback((change: Partial<Route>, replace = false) => {
    const now = parse();
    const next = { ...now, back: replace ? now.back : null, ...(change.view && change.view !== now.view ? { item: null, run: null } : {}), ...change };
    const url = format(next);
    if (url !== window.location.pathname + window.location.search) window.history[replace ? 'replaceState' : 'pushState']({ back: next.back }, '', url);
    setRoute(next);
    routeChanged();
  }, []);
  useEffect(() => {
    const sync = () => setRoute(parse());
    const open = (e: Event) => go((e as CustomEvent<Partial<Route>>).detail);
    window.addEventListener('popstate', sync);
    window.addEventListener(SHOW_PLACE, open);
    const unheard = onShowFile(({ ref, copy }) => go({ view: FILE_VIEW, file: ref || null, copy: copy || null, task: null }));
    return () => { window.removeEventListener('popstate', sync); window.removeEventListener(SHOW_PLACE, open); unheard(); };
  }, [go]);
  return [route, go];
}

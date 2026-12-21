import { Fragment, type ReactNode } from 'react';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Kbd } from '@astryxdesign/core/Kbd';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { PluginSlot } from '../platform/slots';
import { partView, pluginView, railItems, tabOf, viewTitle } from '../platform/pluginViews';
import { tabTag, type NavItem } from '../../../server/src/plugins/ui.shared';
import { goKeysOf, goSaid, useGoKeys } from './goKeys';
import { useSetupOpen } from '../platform/SetupChecklist';
import { ThemeButton } from './ThemeButton';
import { UpdateEntry } from './UpdateEntry';
import { NoticeBell } from './Notices';
import { ProjectSwitch, type Layout } from './Shell';
import { isIconName, NavIcon } from '../platform/icons';
import { viewLabels } from '../platform/viewLabels';
import { useT } from '../platform/i18n';
import { withMod } from '../platform/modKey';
import { PANEL_VIEWS, type PanelView } from '../../../server/src/platform/screens.shared';
import { SETTINGS_HOME, type Place, type View } from '../platform/route';
import type { Notice, PluginShown, Project, State } from '../platform/api';

export const setupStamp = (state: State) => `${state.projects.length}:${state.connections.map((c) => `${c.id}${c.ok}`).join()}`;
const RAIL_MENU_WIDTH = 240;
export const SIDEBAR_TOGGLE_KEY = '\\';
export const RAIL_VIEWS = ['mine', 'board', 'live', 'memory', 'agents', 'pipelines', 'state', 'week', 'review', 'pulls', 'evals', 'customize'] as const;
const RAIL_FIRST: readonly string[] = ['mine', 'board', 'live', 'memory', 'agents', 'pipelines'];
const RAIL_BREAK = 'memory';

export type RailCounts = Partial<Record<PanelView, number>>;

function RailButton({ item, plugins, view, counts, waits, labels, onView }: { item: NavItem; plugins: PluginShown[]; view: View; counts: RailCounts; waits: ReactNode; labels: Record<PanelView, string>; onView: (view: View) => void }) {
  const t = useT();
  const built = RAIL_VIEWS.find((one) => one === item.view) ?? partView(item.view);
  if (built) {
    return (
      <button className={view === built ? 'active' : ''} aria-current={view === built ? 'page' : undefined} aria-label={labels[built]} data-keys={goSaid(t, built)} onClick={() => onView(built)}>
        <NavIcon name={built} />{built === 'mine' ? waits : !!counts[built] && <span className="bell-count">{counts[built]}</span>}
      </button>
    );
  }
  const shown = pluginView(item.view);
  const title = viewTitle(plugins, shown);
  const tab = tabOf(plugins, shown)?.tab;
  const icon = tab?.icon;
  const tag = tab ? tabTag(tab) : '';
  const label = tag ? `${title} · ${tag}` : title;
  return (
    <button className={view === shown ? 'active' : ''} aria-current={view === shown ? 'page' : undefined} aria-label={label} onClick={() => onView(shown)}>
      {isIconName(icon) ? <NavIcon name={icon} /> : <span className="rail-letter" aria-hidden="true">{title.slice(0, 1).toUpperCase()}</span>}
      {tag && <span className="rail-tag" aria-hidden="true">{tag}</span>}
    </button>
  );
}


export function railGroups(items: NavItem[]): { first: NavItem[]; more: NavItem[] } {
  const first: NavItem[] = [];
  const more: NavItem[] = [];
  let inFirst = true;
  for (const item of items) {
    if (!item.plugin) inFirst = RAIL_FIRST.includes(item.view);
    (inFirst ? first : more).push(item);
  }
  return { first, more };
}

export function RailMore({ items, plugins, view, labels, onView, wide = false }: { items: NavItem[]; plugins: PluginShown[]; view: View; labels: Record<PanelView, string>; onView: (view: View) => void; wide?: boolean }) {
  const t = useT();
  if (!items.length) return null;
  const viewOf = (item: NavItem): View => RAIL_VIEWS.find((one) => one === item.view) ?? partView(item.view) ?? pluginView(item.view);
  const here = items.some((item) => viewOf(item) === view);
  const options = items.map((item) => {
    const shown = viewOf(item);
    const built = PANEL_VIEWS.find((one) => one === shown);
    const icon = built ?? tabOf(plugins, pluginView(item.view))?.tab.icon;
    const keys = built ? goKeysOf(built) : undefined;
    return { label: built ? labels[built] : viewTitle(plugins, pluginView(item.view)), ...(isIconName(icon) ? { icon: <NavIcon name={icon} /> } : {}), ...(keys ? { endContent: <Kbd keys={keys} /> } : {}), onClick: () => onView(shown) };
  });
  return (
    <DropdownMenu
      items={options} placement="end" alignment="start" menuWidth={RAIL_MENU_WIDTH}
      renderTrigger={(trigger) => <button {...trigger} type="button" className={`${wide ? 'sidebar-row' : ''}${here ? (wide ? ' on' : 'active') : ''}`} aria-label={t.app.railMore}><NavIcon name="more" />{wide && <span className="sidebar-label">{t.app.railMore}</span>}</button>}
    />
  );
}

interface RailProps {
  state: State; project: Project | undefined; view: View; counts: RailCounts;
  layout: Layout | null; onLayout: (next: Layout) => void;
  notices: Notice[]; waitingPeople: number; waits: ReactNode; activity: ReactNode; person: string;
  expanded: boolean; onExpand: (open: boolean) => void; sidebar: (bottom: ReactNode) => ReactNode;
  onView: (view: View) => void; onSettings: (section: Place) => void; onNotice: (notice: Notice) => void; onProject: (id: string) => void; onAddProject: () => void;
}

function SettingsButton({ state, view, waitingPeople, wide, onSettings }: Pick<RailProps, 'state' | 'view' | 'waitingPeople' | 'onSettings'> & { wide: string | false }) {
  const t = useT();
  const brokenConnection = state.connections.some((c) => c.checked && !c.ok);
  const setupOpen = useSetupOpen(setupStamp(state));
  const on = view === 'settings';
  return (
    <button className={wide ? `sidebar-row${on ? ' on' : ''}` : on ? 'active' : ''} aria-current={on ? 'page' : undefined} data-keys={goSaid(t, 'settings')} aria-label={waitingPeople ? t.people.someoneWaits(waitingPeople) : t.settings.button} onClick={() => onSettings(brokenConnection ? 'models' : waitingPeople ? 'people' : setupOpen ? 'general' : SETTINGS_HOME)}>
      <NavIcon name="settings" />{wide && <span className="sidebar-label">{wide}</span>}
      {brokenConnection && <span className="rail-flag"><StatusDot variant="error" label={t.connections.failed} /></span>}
      {!brokenConnection && waitingPeople > 0 && <span className="bell-count">{waitingPeople}</span>}
      {!brokenConnection && !waitingPeople && setupOpen > 0 && <span className="rail-flag"><StatusDot variant="warning" label={t.setup.notReady(setupOpen)} /></span>}
    </button>
  );
}

function ChatToggle({ layout, onLayout }: Pick<RailProps, 'layout' | 'onLayout'>) {
  const t = useT();
  if (!layout) return null;
  return <button className={layout !== 'panel' ? 'active' : ''} aria-pressed={layout !== 'panel'} aria-label={t.chat.tab} onClick={() => onLayout(layout === 'split' ? 'panel' : 'split')}><NavIcon name="chat" /></button>;
}

export function Rail(props: RailProps) {
  const { state, project, view, counts, layout, onLayout, notices, waits, onView, onSettings, onNotice, onProject, onAddProject, expanded, onExpand } = props;
  const t = useT();
  const labels = viewLabels(t);
  const groups = railGroups(railItems(RAIL_VIEWS, state.plugins ?? []));
  useGoKeys((target) => (target === 'settings' ? onSettings(SETTINGS_HOME) : onView(target)));
  if (expanded && project) {
    return props.sidebar(
      <>
        {props.activity}
        <SettingsButton state={state} view={view} waitingPeople={props.waitingPeople} onSettings={onSettings} wide={props.person || t.settings.button} />
        <PluginSlot name="rail" />
        <ChatToggle layout={layout} onLayout={onLayout} />
        <UpdateEntry />
        <ThemeButton />
        <NoticeBell notices={notices} state={state} onOpen={onNotice} />
      </>,
    );
  }
  return (
    <nav className="rail" aria-label={t.app.navAria}>
      <button type="button" className="rail-expand" aria-label={`${t.sidebar.expand} · ${withMod(SIDEBAR_TOGGLE_KEY)}`} onClick={() => onExpand(true)}><NavIcon name="rail" /></button>
      {project && <ProjectSwitch state={state} project={project} onSelect={onProject} onAdd={onAddProject} />}
      {groups.first.map((item) => <Fragment key={item.view}>{item.view === RAIL_BREAK && <span className="rail-rule" aria-hidden="true" />}<RailButton item={item} plugins={state.plugins ?? []} view={view} counts={counts} waits={waits} labels={labels} onView={onView} /></Fragment>)}
      <RailMore items={groups.more} plugins={state.plugins ?? []} view={view} labels={labels} onView={onView} />
      <PluginSlot name="rail" />
      <span className="spacer" />
      <ChatToggle layout={layout} onLayout={onLayout} />
      <UpdateEntry />
      <ThemeButton />
      <NoticeBell notices={notices} state={state} onOpen={onNotice} />
      <SettingsButton state={state} view={view} waitingPeople={props.waitingPeople} onSettings={onSettings} wide={false} />
    </nav>
  );
}

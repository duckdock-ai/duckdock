import { LAYOUT_KEY } from '../platform/layout';
import { isPluginView } from '../platform/pluginViews';
import { useStripScroll } from '../platform/useStripScroll';
import { ProjectGlyph } from './ProjectGlyph';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { pointDoor, pointMark } from '../platform/AgentPointer';
import { PANEL_VIEWS } from '../../../server/src/platform/screens.shared';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Popover } from '@astryxdesign/core/Popover';
import type { Project, State, Task } from '../platform/api';
import { NavIcon, type IconName } from '../platform/icons';
import { useT } from '../platform/i18n';
import type { View } from '../platform/route';

export type Layout = 'split' | 'panel' | 'chat';
const LAYOUTS: Layout[] = ['split', 'panel', 'chat'];
const OLD_CHAT_KEY = 'duckdock.chat';

export function useLayout(): [Layout, (next: Layout) => void] {
  const [layout, setLayout] = useState<Layout>(() => {
    const saved = LAYOUTS.find((l) => l === localStorage.getItem(LAYOUT_KEY));
    return saved ?? (localStorage.getItem(OLD_CHAT_KEY) === 'closed' ? 'panel' : 'split');
  });
  return [layout, (next) => { localStorage.setItem(LAYOUT_KEY, next); setLayout(next); }];
}


const FOLLOW_KEY = 'duckdock.follow';
export function useFollow(): [boolean, (on: boolean) => void] {
  const [follow, setFollow] = useState(localStorage.getItem(FOLLOW_KEY) !== 'off');
  return [follow, (on) => { localStorage.setItem(FOLLOW_KEY, on ? 'on' : 'off'); setFollow(on); }];
}

const tabsKey = (project: string) => `duckdock.tabs.${project}`;
const isView = (value: unknown): value is View => typeof value === 'string' && (isPluginView(value) || PANEL_VIEWS.some((view) => view === value));
const savedTabs = (project: string): View[] => {
  try { const raw: unknown = JSON.parse(sessionStorage.getItem(tabsKey(project)) ?? '[]'); return Array.isArray(raw) ? raw.filter(isView) : []; } catch { return []; }
};

const withView = (tabs: View[], view: View): View[] => (tabs.includes(view) ? tabs : [...tabs, view]);

export function useTabs(project: string | undefined, view: View): [View[], (closed: View) => View[]] {
  const [held, setHeld] = useState<{ project: string | undefined; view: View; tabs: View[] }>(() => ({ project, view, tabs: withView(project ? savedTabs(project) : [], view) }));
  let { tabs } = held;
  if (held.project !== project || held.view !== view) {
    tabs = withView(held.project !== project ? (project ? savedTabs(project) : []) : held.tabs, view);
    setHeld({ project, view, tabs });
  }
  useEffect(() => { if (project) sessionStorage.setItem(tabsKey(project), JSON.stringify(tabs)); }, [project, tabs]);
  const close = (closed: View) => { const left = tabs.filter((v) => v !== closed); setHeld({ project, view, tabs: left }); return left; };
  return [tabs, close];
}

const countIn = (state: State, project: string, status: Task['status']) => state.tasks.filter((x) => x.project_id === project && x.status === status && !x.archived).length;
const waitingIn = (state: State, project: string) => countIn(state, project, 'review');
const PATH_TAIL = 2;
const shortPath = (path: string) => { const parts = path.split(/[\\/]/).filter(Boolean); return parts.length > PATH_TAIL ? `…/${parts.slice(-PATH_TAIL).join('/')}` : path; };

export function ProjectSwitch({ state, project, onSelect, onAdd, wide = false }: { state: State; project: Project; onSelect: (id: string) => void; onAdd: () => void; wide?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const elsewhere = state.projects.filter((p) => p.id !== project.id).reduce((sum, p) => sum + waitingIn(state, p.id), 0);
  const list = (
    <div className="project-list">
      {state.projects.map((p) => {
        const waiting = waitingIn(state, p.id);
        const running = countIn(state, p.id, 'running');
        return (
          <button key={p.id} type="button" className={p.id === project.id ? 'on' : ''} aria-current={p.id === project.id ? 'true' : undefined} autoFocus={p.id === project.id} onClick={() => { setOpen(false); onSelect(p.id); }}>
            <span className="project-mark" aria-hidden="true">{p.id === project.id && <NavIcon name="check" />}</span>
            <ProjectGlyph project={p} />
            <span className="project-about">
              <span className="project-name">{p.name}{p.id === project.id && <span className="project-here">{t.app.projectHere}</span>}</span>
              <span className="project-where" title={p.repo_path}><span className="project-path">{shortPath(p.repo_path)}</span><NavIcon name="branch" /><span>{p.base_branch}</span></span>
            </span>
            <span className="project-counts">
              {running > 0 && <span className="project-running">{t.app.runningNow(running)}</span>}
              {waiting > 0 && <Badge variant="purple" label={t.app.inReview(waiting)} />}
            </span>
          </button>
        );
      })}
      <Button variant="ghost" size="sm" label={t.app.addProjectShort} onClick={() => { setOpen(false); onAdd(); }} />
    </div>
  );
  return (
    <Popover content={list} isOpen={open} onOpenChange={setOpen} placement={wide ? 'below' : 'end'} alignment="start">
      <button type="button" className={wide ? 'sidebar-project' : 'project-switch'} aria-label={t.app.project(project.name)}>
        <ProjectGlyph project={project} />
        {wide && <span className="sidebar-project-name">{project.name}</span>}
        {wide && <NavIcon name="down" />}
        {!wide && elsewhere > 0 && <span className="bell-count">{elsewhere}</span>}
      </button>
    </Popover>
  );
}

interface PanelBarProps {
  layout: Layout; onLayout: (next: Layout) => void;
  tabs: View[]; view: View; label: (view: View) => string; iconOf: (view: View) => IconName | undefined;
  onPick: (view: View) => void; onClose: (view: View) => void;
  follow: boolean; onFollow: (on: boolean) => void;
  children?: ReactNode;
}
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function sliding(change: () => void) {
  if (calm() || !('startViewTransition' in document)) { change(); return; }
  document.startViewTransition(() => flushSync(change));
}

function TabIcon({ icon }: { icon: IconName | undefined }) {
  return icon ? <span className="panel-tab-icon" aria-hidden="true"><NavIcon name={icon} /></span> : null;
}

export function PanelBar({ layout, onLayout, tabs, view, label, iconOf, onPick, onClose, follow, onFollow, children }: PanelBarProps) {
  const t = useT();
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => { strip.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [view, tabs.length, layout]);
  const scroll = useStripScroll(strip, `${tabs.join()} ${layout}`);
  return (
    <div className="panel-bar">
      {layout === 'panel' && <button type="button" className="panel-chat" onClick={() => onLayout('split')}><NavIcon name="chat" />{t.chat.tab}</button>}
      {scroll.overflows && <button type="button" className="icon-btn strip-arrow to-start" aria-label={t.app.tabsBack} disabled={!scroll.before} onClick={scroll.back}><NavIcon name="prev" /></button>}
      <div className="panel-tabs" role="tablist" aria-label={t.app.panelTabs} ref={strip} {...pointDoor('view')}>
        {tabs.map((v) => (
          <span key={v} className={`panel-tab${v === view ? ' on' : ''}`} style={{ viewTransitionName: `panel-tab-${v.replace(/[^a-z0-9-]/gi, '-')}` }} {...pointMark('view', v)}>
            {v === view && <span className="panel-tab-sheet" aria-hidden="true" />}
            <button type="button" role="tab" aria-selected={v === view} title={label(v)} onClick={() => { if (v !== view) sliding(() => onPick(v)); }}><TabIcon icon={iconOf(v)} /><span className={`panel-tab-label${iconOf(v) ? ' can-hide' : ''}`}>{label(v)}</span></button>
            {tabs.length > 1 && <button type="button" className="panel-tab-close" aria-label={t.app.closeTab(label(v))} onClick={() => onClose(v)}><NavIcon name="close" /></button>}
          </span>
        ))}
      </div>
      {scroll.overflows && <button type="button" className="icon-btn strip-arrow" aria-label={t.app.tabsForth} disabled={!scroll.after} onClick={scroll.forth}><NavIcon name="next" /></button>}
      <span className="spacer" />
      {children}
      <button type="button" className="icon-btn" aria-pressed={follow} aria-label={t.app.follow} onClick={() => onFollow(!follow)}><NavIcon name="follow" /></button>
      {layout === 'panel'
        ? <button type="button" className="icon-btn" aria-label={t.app.panelSplit} onClick={() => onLayout('split')}><NavIcon name="split" /></button>
        : <button type="button" className="icon-btn" aria-label={t.app.panelFull} onClick={() => onLayout('panel')}><NavIcon name="expand" /></button>}
      <button type="button" className="icon-btn" aria-label={t.app.panelClose} onClick={() => onLayout('chat')}><NavIcon name="close" /></button>
    </div>
  );
}

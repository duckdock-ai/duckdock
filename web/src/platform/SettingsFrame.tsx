import { Fragment, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { pointMark } from './AgentPointer';
import { NavIcon, type IconName } from './icons';
import { useT } from './i18n';
import { MAC_KEYS } from './keys';

export interface Crumb { label: string; open?: () => void; point?: Record<string, string> }
export interface SearchEntry { key: string; label: string; context: string; mark?: string; words?: string; open: () => void }
export interface HomeRow { key: string; icon: IconName; title: string; hint: string; meta?: ReactNode; open: () => void }
export interface HomeGroup { key: string; title: string; hint: string; rows: HomeRow[] }

const SEARCH_KEY = 'k';
const SEARCH_SHOWN = 8;
const SETTING_KIND = 'setting';
const OPEN_LAYER = '[role="dialog"], [aria-modal="true"], [role="menu"], [role="listbox"]';

const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

const layerOpen = () => [...document.querySelectorAll(OPEN_LAYER)].some((layer) => layer.checkVisibility());

let landing: string | null = null;
const markSelector = (mark: string) => Object.entries(pointMark(SETTING_KIND, mark)).map(([attr, value]) => `[${attr}="${CSS.escape(value)}"]`).join('');

function land(mark: string): boolean {
  const row = document.querySelector(markSelector(mark));
  if (!row) return false;
  landing = null;
  row.scrollIntoView({ block: 'center' });
  row.classList.remove('set-landed');
  row.classList.add('set-landed');
  row.addEventListener('animationend', () => row.classList.remove('set-landed'), { once: true });
  return true;
}

export function useLanding(place: string) {
  useEffect(() => {
    const wanted = landing;
    if (!wanted || land(wanted)) return undefined;
    const watcher = new MutationObserver(() => { if (land(wanted)) watcher.disconnect(); });
    watcher.observe(document.body, { childList: true, subtree: true });
    return () => watcher.disconnect();
  }, [place]);
}

export const openSettingEntry = (entry: SearchEntry) => { landing = entry.mark ?? null; entry.open(); };

function useBackOnEscape(back: (() => void) | undefined) {
  useEffect(() => {
    if (!back) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || typing(e.target) || layerOpen()) return;
      back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [back]);
}

function matches(entries: SearchEntry[], query: string): SearchEntry[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return entries.filter((entry) => words.every((word) => `${entry.label} ${entry.context} ${entry.words ?? ''}`.toLowerCase().includes(word))).slice(0, SEARCH_SHOWN);
}

function SettingsSearch({ entries }: { entries: SearchEntry[] }) {
  const t = useT();
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState(0);
  const found = matches(entries, query);
  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== SEARCH_KEY || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      e.preventDefault();
      field.current?.focus();
      field.current?.select();
    };
    window.addEventListener('keydown', focus);
    return () => window.removeEventListener('keydown', focus);
  }, []);
  const choose = (entry: SearchEntry | undefined) => { if (!entry) return; setQuery(''); field.current?.blur(); openSettingEntry(entry); };
  const onKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setChosen((at) => (found.length ? (at + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length : 0)); }
    if (e.key === 'Enter') { e.preventDefault(); choose(found[chosen]); }
    if (e.key === 'Escape') { e.preventDefault(); setQuery(''); field.current?.blur(); }
  };
  return (
    <div className="set-search">
      <label className="set-search-field">
        <NavIcon name="search" />
        <input ref={field} type="search" value={query} placeholder={t.settings.searchAll} aria-label={t.settings.searchAll} onChange={(e) => { setQuery(e.target.value); setChosen(0); }} onKeyDown={onKey} onBlur={() => setQuery('')} />
        {!query && <kbd>{MAC_KEYS ? '⌘K' : 'Ctrl K'}</kbd>}
      </label>
      {query.trim() && (
        <div className="set-search-found" role="listbox" aria-label={t.settings.searchResults}>
          {found.map((entry, i) => (
            <button key={entry.key} type="button" role="option" aria-selected={i === chosen} className={i === chosen ? 'on' : ''} onMouseEnter={() => setChosen(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(entry)}>
              <span className="set-search-label">{entry.label}</span>
              <span className="set-search-context">{entry.context}</span>
            </button>
          ))}
          {!found.length && <Text type="supporting" color="secondary">{t.settings.searchNothing}</Text>}
        </div>
      )}
    </div>
  );
}

export function Crumbs({ trail }: { trail: Crumb[] }) {
  const t = useT();
  return (
    <nav className="set-crumbs" aria-label={t.settings.navAria}>
      {trail.map((crumb, i) => (
        <Fragment key={crumb.label}>
          {i > 0 && <span className="set-crumb-sep" aria-hidden><NavIcon name="next" /></span>}
          {crumb.open && i < trail.length - 1 ? <button type="button" onClick={crumb.open} {...crumb.point}>{crumb.label}</button> : <span aria-current="page">{crumb.label}</span>}
        </Fragment>
      ))}
    </nav>
  );
}

export const backOf = (trail: Crumb[]) => trail.findLast((crumb, i) => crumb.open && i < trail.length - 1)?.open;

interface FrameProps { trail: Crumb[]; title?: string; icon?: ReactNode; badge?: ReactNode; lead?: string; aside?: ReactNode; search?: SearchEntry[]; footer?: ReactNode; children: ReactNode }
export function SettingsFrame({ trail, title, icon, badge, lead, aside, search, footer, children }: FrameProps) {
  useBackOnEscape(backOf(trail));
  return (
    <div className="settings-frame">
      <div className="settings-main">
        <div className="set-page">
          <header className="set-head">
            <div className="set-head-top">
              <Crumbs trail={trail} />
              {search && <SettingsSearch entries={search} />}
            </div>
            {title && <div className="set-hero">{icon}<h1 title={title}>{title}</h1>{badge && <span className="set-badge">{badge}</span>}<span className="set-hero-gap" />{aside}</div>}
          </header>
          {lead && <div className="set-lead"><Text color="secondary">{lead}</Text></div>}
          {children}
        </div>
      </div>
      {footer}
    </div>
  );
}

export function SettingsHome({ groups, lead, footer }: { groups: HomeGroup[]; lead?: ReactNode; footer?: ReactNode }) {
  return (
    <div className="set-home">
      {lead}
      {groups.filter((group) => group.rows.length).map((group) => (
        <section key={group.key} className="set-group-panel">
          <header><Text weight="semibold">{group.title}</Text><Text type="supporting" color="secondary">{group.hint}</Text></header>
          <div className="set-home-rows">
            {group.rows.map((row) => (
              <button key={row.key} type="button" className="set-home-row" onClick={row.open}>
                <span className="set-home-icon"><NavIcon name={row.icon} /></span>
                <span className="set-home-text"><Text weight="medium" maxLines={1}>{row.title}</Text><Text type="supporting" color="secondary" maxLines={1}>{row.hint}</Text></span>
                {row.meta && <span className="set-home-meta">{row.meta}</span>}
                <span className="set-home-chevron"><NavIcon name="next" /></span>
              </button>
            ))}
          </div>
        </section>
      ))}
      {footer && <footer className="set-home-footer">{footer}</footer>}
    </div>
  );
}

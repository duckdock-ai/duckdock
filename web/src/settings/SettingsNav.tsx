import { useState, type ReactNode } from 'react';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import type { Section } from '../../../server/src/platform/screens.shared';
import { NavIcon, type IconName } from '../platform/icons';
import { useT, type Dict } from '../platform/i18n';

interface NavItem { id: Section; icon: IconName; label: (t: Dict) => string }
const GROUPS: NavItem[][] = [
  [
    { id: 'project', icon: 'folder', label: (t) => t.settings.project },
    { id: 'general', icon: 'settings', label: (t) => t.settings.general },
    { id: 'notifications', icon: 'bell', label: (t) => t.notify.title },
    { id: 'people', icon: 'mine', label: (t) => t.people.title },
    { id: 'accounts', icon: 'lock', label: (t) => t.accounts.title },
  ],
  [
    { id: 'models', icon: 'model', label: (t) => t.settings.models },
    { id: 'services', icon: 'link', label: (t) => t.services.title },
    { id: 'skills', icon: 'star', label: (t) => t.settings.skills },
    { id: 'plugins', icon: 'customize', label: (t) => t.plugins.title },
  ],
];

interface Props { current: Section; hidden?: Section[]; flagged?: Section[]; onPick: (section: Section) => void; children: ReactNode }
export function SettingsLayout({ current, hidden = [], flagged = [], onPick, children }: Props) {
  const t = useT();
  const [search, setSearch] = useState('');
  const wanted = search.trim().toLowerCase();
  const groups = GROUPS.map((group) => group.filter((item) => !hidden.includes(item.id) && (!wanted || item.label(t).toLowerCase().includes(wanted)))).filter((group) => group.length);
  return (
    <div className="settings-frame">
    <div className="settings-shell">
      <nav className="settings-nav" aria-label={t.settings.navAria}>
        <label className="settings-search">
          <NavIcon name="search" />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t.settings.searchSections} aria-label={t.settings.searchSections} />
        </label>
        {groups.map((group) => (
          <div key={group[0]?.id} className="settings-nav-group">
            {group.map((item) => (
              <button key={item.id} type="button" className={current === item.id ? 'on' : ''} aria-current={current === item.id ? 'page' : undefined} onClick={() => onPick(item.id)}>
                <NavIcon name={item.icon} /><span className="settings-nav-label">{item.label(t)}</span>
                {flagged.includes(item.id) && <StatusDot variant="error" label={t.connections.failed} />}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="settings-main page-content">{children}</div>
    </div>
    </div>
  );
}

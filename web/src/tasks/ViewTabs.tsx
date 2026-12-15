import { useState, type MouseEvent, type ReactNode } from 'react';
import { More } from '../platform/More';
import { api, type SavedView, type ViewSettings } from '../platform/api';
import { ask } from '../platform/confirm';
import { NavIcon } from '../platform/icons';
import { useT } from '../platform/i18n';

interface Props {
  projectId: string; views: SavedView[];
  fixed: { id: string; name: string }[];
  picked: string | null; onPick: (id: string | null) => void;
  current: ViewSettings; notify: (m: string) => void; end?: ReactNode;
}

export const keepFocus = (e: MouseEvent) => e.preventDefault();

export const saveView = (projectId: string, view: { id?: string; name: string; settings: ViewSettings }) => api<SavedView>(`/projects/${projectId}/views`, 'POST', view);

export function ViewTabs({ projectId, views, fixed, picked, onPick, current, notify, end }: Props) {
  const t = useT();
  const [renaming, setRenaming] = useState<string | null>(null);
  const fail = (e: Error) => notify(e.message);
  const add = () => saveView(projectId, { name: t.views.fresh(views.length + 1), settings: current }).then((made) => { onPick(made.id); setRenaming(made.id); }).catch(fail);
  const rename = (view: SavedView, name: string) => { setRenaming(null); if (name && name !== view.name) saveView(projectId, { id: view.id, name, settings: view.settings }).catch(fail); };
  const remove = async (view: SavedView) => { if (await ask(t.views.removeConfirm(view.name), t.common.delete)) api(`/views/${view.id}`, 'DELETE').then(() => onPick(null)).catch(fail); };
  return (
    <div className="view-tabs" role="tablist" aria-label={t.views.aria}>
      <button type="button" role="tab" aria-selected={picked === null} className={picked === null ? 'on' : ''} onMouseDown={keepFocus} onClick={() => onPick(null)}>{t.views.all}</button>
      {fixed.map((view) => <button key={view.id} type="button" role="tab" aria-selected={picked === view.id} className={picked === view.id ? 'on' : ''} onMouseDown={keepFocus} onClick={() => onPick(view.id)}>{view.name}</button>)}
      {views.map((view) => (renaming === view.id ? (
        <input
          key={view.id} className="view-tab-name" defaultValue={view.name} maxLength={60} aria-label={t.views.name} autoFocus onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => rename(view, e.currentTarget.value.trim())} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') setRenaming(null); }}
        />
      ) : (
        <span key={view.id} className={`view-tab${picked === view.id ? ' on' : ''}`}>
          <button type="button" role="tab" aria-selected={picked === view.id} onMouseDown={keepFocus} onClick={() => onPick(view.id)} onDoubleClick={() => setRenaming(view.id)}>{view.name}</button>
          {picked === view.id && (
            <More
              label={t.views.actions(view.name)} alignment="start" menuWidth={220}
              items={[
                { icon: <NavIcon name="edit" />, label: t.chat.rename, onClick: () => setRenaming(view.id) },
                { icon: <NavIcon name="copy" />, label: t.memory.duplicate, onClick: () => { saveView(projectId, { name: t.memory.copyOf(view.name), settings: view.settings }).then((made) => onPick(made.id)).catch(fail); } },
                { type: 'divider' },
                { icon: <NavIcon name="trash" />, label: t.common.delete, variant: 'destructive', onClick: () => { void remove(view); } },
              ]}
            />
          )}
        </span>
      )))}
      <button type="button" className="view-tab-add tip start" aria-label={t.views.add} onMouseDown={keepFocus} onClick={() => { void add(); }}><NavIcon name="plus" /></button>
      <span className="spacer" />
      {end}
    </div>
  );
}

import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { SnoozeMenu, useSnoozes } from '../platform/snoozes';
import { Button } from '@astryxdesign/core/Button';
import { Popover } from '@astryxdesign/core/Popover';
import { Text } from '@astryxdesign/core/Text';
import { api, type Notice, type NotifyShown, type State } from '../platform/api';
import { sounds, wants } from '../../../server/src/people/notify.shared';
import { NavIcon } from '../platform/icons';
import { useT } from '../platform/i18n';
import { lookingAt } from '../platform/route';

const CAN_NOTIFY = typeof Notification !== 'undefined';
function showInBrowser(notice: Notice, title: string, onOpen: (notice: Notice) => void) {
  if (!CAN_NOTIFY || Notification.permission !== 'granted') return;
  const shown = new Notification(title, { body: notice.text, tag: `duckdock-${notice.id}` });
  shown.onclick = () => { window.focus(); onOpen(notice); shown.close(); };
}

export function useNotices(me: string | null, onOpen: (notice: Notice) => void, heading: (notice: Notice) => string) {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [settings, setSettings] = useState<NotifyShown | null>(null);
  const open = useEffectEvent(onOpen);
  const title = useEffectEvent(heading);
  const audible = useEffectEvent((notice: Notice) => !!settings && sounds(settings, notice.kind, 'desktop', new Date()));
  const listed = useEffectEvent((notice: Notice) => !settings || wants(settings, notice.kind, 'inbox'));
  useEffect(() => {
    const load = () => {
      api<Notice[]>('/notices').then(setNotices).catch(() => undefined);
      api<NotifyShown>('/person/notify').then(setSettings).catch(() => undefined);
    };
    void load();
    const one = (e: Event) => {
      const notice = (e as CustomEvent<Notice>).detail;
      if (me && notice.people?.length && !notice.people.includes(me)) return;
      if (!notice.read && !notice.closed && !document.hidden && notice.task_id && lookingAt().task === notice.task_id) { void api('/notices/read', 'POST', { ids: [notice.id] }); return; }
      if (audible(notice) && !notice.closed && !notice.read && document.hidden) showInBrowser(notice, title(notice), open);
      if (!listed(notice)) return;
      setNotices((all) => [notice, ...all.filter((n) => n.id !== notice.id)].sort((a, b) => Number(a.closed !== null) - Number(b.closed !== null) || b.id - a.id));
    };
    window.addEventListener('duckdock-notice', one);
    window.addEventListener('duckdock-notices', load);
    return () => { window.removeEventListener('duckdock-notice', one); window.removeEventListener('duckdock-notices', load); };
  }, [me]);
  const { isSnoozed } = useSnoozes();
  return useMemo(() => notices.filter((notice) => !isSnoozed('notice', String(notice.id))), [notices, isSnoozed]);
}

export const unreadOf = (notices: Notice[]) => notices.filter((n) => !n.read && !n.closed);

const ICON_SIZE = 64;
function pageIcon(waiting: boolean): string {
  const style = getComputedStyle(document.documentElement);
  const colour = (token: string) => style.getPropertyValue(token).trim();
  const dot = waiting ? `<circle cx="50" cy="14" r="12" fill="${colour('--color-error')}"/>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ICON_SIZE} ${ICON_SIZE}"><rect width="${ICON_SIZE}" height="${ICON_SIZE}" rx="14" fill="${colour('--color-background-surface')}"/><text x="32" y="45" text-anchor="middle" font-family="system-ui, sans-serif" font-size="38" font-weight="700" fill="${colour('--color-text-primary')}">D</text>${dot}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
export function useTabSignal(waiting: number) {
  useEffect(() => {
    document.title = waiting ? `(${waiting}) DuckDock` : 'DuckDock';
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]') ?? document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'icon' }));
    link.href = pageIcon(waiting > 0);
  }, [waiting]);
}

export function NoticeBell({ notices, state, onOpen }: { notices: Notice[]; state: State; onOpen: (notice: Notice) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [permission, setPermission] = useState(CAN_NOTIFY ? Notification.permission : 'denied');
  const unread = unreadOf(notices);
  const projectName = (id: string) => state.projects.find((p) => p.id === id)?.name ?? '';
  const pick = (notice: Notice) => { setOpen(false); void api('/notices/read', 'POST', { ids: [notice.id] }); onOpen(notice); };
  const list = (
    <div className="notices">
      <div className="notices-head">
        <Text weight="bold">{t.notices.title}</Text>
        {unread.length > 0 && <Button variant="ghost" size="sm" label={t.notices.readAll} onClick={() => void api('/notices/read', 'POST', {})} />}
      </div>
      {CAN_NOTIFY && permission === 'default' && (
        <div className="notices-ask">
          <Text type="supporting" color="secondary">{t.notices.browserHint}</Text>
          <Button size="sm" label={t.notices.browserAllow} onClick={() => void Notification.requestPermission().then(setPermission)} />
        </div>
      )}
      {notices.length === 0 && <Text type="supporting" color="secondary">{t.notices.empty}</Text>}
      {notices.map((n) => (
        <div key={n.id} className="notice-row">
          <button type="button" className={`notice${n.closed ? ' closed' : ''}${!n.read && !n.closed ? ' unread' : ''}`} onClick={() => pick(n)}>
            <span className="notice-top"><b>{t.notices.kinds[n.kind] ?? n.kind}</b><small>{projectName(n.project_id)} · {new Date(n.created).toLocaleTimeString(t.time.locale, { hour: '2-digit', minute: '2-digit' })}</small></span>
            <span className="notice-title">{n.title}</span>
            {n.text && <small className="notice-text">{n.text}</small>}
          </button>
          {!n.closed && <span className="notice-snooze"><SnoozeMenu target={{ kind: 'notice', id: String(n.id) }} /></span>}
        </div>
      ))}
    </div>
  );
  return (
    <Popover content={list} isOpen={open} onOpenChange={setOpen} placement="end" alignment="end">
      <button type="button" className="bell" aria-label={t.notices.bell(unread.length)}>
        <NavIcon name="bell" />
        {unread.length > 0 && <span className="bell-count">{unread.length}</span>}
      </button>
    </Popover>
  );
}

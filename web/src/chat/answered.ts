import { useEffect, useEffectEvent, useRef } from 'react';
import { sounds } from '../../../server/src/people/notify.shared';
import { api, type ChatLine, type NotifyShown, type Project } from '../platform/api';
import { useT } from '../platform/i18n';

const CAN_NOTIFY = typeof Notification !== 'undefined';
const BODY_CHARS = 180;
const plain = (text: string) => text.replace(/[`*_#>|[\]]/g, '').replace(/\s+/g, ' ').trim();

export function useAnsweredNotice(project: Project, busy: boolean, lines: ChatLine[]) {
  const t = useT();
  const was = useRef(busy);
  const tell = useEffectEvent(() => {
    const said = lines.findLast((line) => line.role === 'agent' || line.role === 'failure');
    const body = said?.role === 'agent' ? plain(said.text).slice(0, BODY_CHARS) : t.chat.answeredFailed;
    void api<NotifyShown>('/person/notify').then((settings) => {
      if (!sounds(settings, 'answered', 'desktop', new Date())) return;
      const shown = new Notification(t.chat.answeredTitle(project.name), { body, tag: `duckdock-answer-${project.id}` });
      shown.onclick = () => { window.focus(); shown.close(); };
    }).catch(() => undefined);
  });
  useEffect(() => {
    const ended = was.current && !busy;
    was.current = busy;
    if (!ended || !CAN_NOTIFY || Notification.permission !== 'granted' || (!document.hidden && document.hasFocus())) return;
    tell();
  }, [busy]);
}

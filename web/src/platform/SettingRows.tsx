import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { pointMark } from './AgentPointer';
import { useT } from './i18n';
import { NavIcon } from './icons';

const SETTING_KIND = 'setting';
const marked = (mark: string | undefined) => (mark ? pointMark(SETTING_KIND, mark) : {});

interface GroupProps { title?: string; hint?: string; more?: string; mark?: string; badge?: ReactNode; links?: boolean; children: ReactNode }
export function SettingGroup({ title, hint, more, mark, badge, links, children }: GroupProps) {
  return (
    <section className="set-group-panel" {...marked(mark)}>
      {title && <header><span className="set-group-title"><Text weight="semibold">{title}</Text>{badge}</span>{hint && <GroupHint hint={hint} more={more} />}</header>}
      <div className={links ? 'set-home-rows' : 'pref-rows'}>{children}</div>
    </section>
  );
}

function GroupHint({ hint, more }: { hint: string; more: string | undefined }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <Text type="supporting" color="secondary">
      {hint}{more && open && <> {more}</>}
      {more && <> <button type="button" className="set-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? t.settings.learnLess : t.settings.learnMore}</button></>}
    </Text>
  );
}

const ROWS = '.pref-row, .pref-link, .transfer';
function useRowCount() {
  const body = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(0);
  useLayoutEffect(() => {
    const element = body.current;
    if (!element) return undefined;
    const update = () => setCount(element.querySelectorAll(ROWS).length);
    const watcher = new MutationObserver(update);
    update();
    watcher.observe(element, { childList: true, subtree: true });
    return () => watcher.disconnect();
  }, []);
  return { body, count };
}

export function SettingDisclosure({ title, hint, isOpen, children }: { title: string; hint?: string; isOpen?: boolean; children: ReactNode }) {
  const { body, count } = useRowCount();
  return (
    <details className="set-disclosure" open={isOpen}>
      <summary>
        <span className="set-disclosure-text"><Text weight="semibold">{title}</Text>{hint && <Text type="supporting" color="secondary">{hint}</Text>}</span>
        {count > 0 && <span className="set-disclosure-count">{count}</span>}
        <span className="set-disclosure-caret"><NavIcon name="down" /></span>
      </summary>
      <div className="set-disclosure-body" ref={body}>{children}</div>
    </details>
  );
}

export function SettingRow({ label, hint, wide, mark, isFocused, children }: { label: string; hint?: string; wide?: boolean; mark?: string; isFocused?: boolean; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (isFocused) row.current?.scrollIntoView({ block: 'center' }); }, [isFocused]);
  return (
    <div ref={row} className={`pref-row${wide ? ' wide' : ''}${isFocused ? ' focused' : ''}`} {...marked(mark)}>
      <div className="pref-row-text"><Text weight="medium">{label}</Text>{hint && <Text type="supporting" color="secondary">{hint}</Text>}</div>
      <div className="pref-row-control">{children}</div>
    </div>
  );
}

export interface LinkRow { label: string; hint?: string; value?: ReactNode; icon?: ReactNode; aside?: ReactNode; dim?: boolean; point?: Record<string, string>; onOpen: () => void }
export function SettingLink({ label, hint, value, icon, aside, dim, point, onOpen }: LinkRow) {
  const link = (
    <button type="button" className={`pref-link${dim ? ' dim' : ''}`} onClick={onOpen} {...point}>
      {icon && <span className="pref-link-icon">{icon}</span>}
      <span className="pref-row-text"><Text weight="medium" maxLines={1}>{label}</Text>{hint && <Text type="supporting" color="secondary" maxLines={1}>{hint}</Text>}</span>
      {value !== undefined && <span className="pref-link-value">{value}</span>}
      <span className="pref-link-chevron"><NavIcon name="next" /></span>
    </button>
  );
  return aside ? <div className="pref-link-with">{link}<span className="pref-link-aside">{aside}</span></div> : link;
}

interface SaveBarProps { dirty: boolean; canSave: boolean; label: string; saveLabel: string; point?: Record<string, string>; onSave: () => void }
export function SaveBar({ dirty, canSave, label, saveLabel, point, onSave }: SaveBarProps) {
  if (!dirty) return null;
  return (
    <div className="set-savebar" role="status">
      <Text weight="medium">{label}</Text>
      <button type="button" className="set-save" disabled={!canSave} onClick={onSave} {...point}>{saveLabel}</button>
    </div>
  );
}

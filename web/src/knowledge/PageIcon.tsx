import { useEffect, useRef, useState } from 'react';
import { useT } from '../platform/i18n';

const ICONS = ['📄', '📝', '📌', '📚', '📖', '🗂️', '🧭', '🗺️', '🎯', '✅', '⚠️', '🚧', '🐛', '🔧', '⚙️', '🧪', '🔬', '🚀', '📦', '🔒', '🔑', '💡', '🧠', '💬', '👥', '📅', '⏱️', '📈', '💰', '🎨', '🖥️', '📱', '🌐', '🗄️', '🔌', '🤖'];
const ICON_LENGTH = 8;

export function PageIcon({ icon, onPick }: { icon: string; onPick: (icon: string) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', key); };
  }, [open]);
  const pick = (next: string) => { setOpen(false); if (next !== icon) onPick(next); };
  return (
    <span className="page-icon" ref={box}>
      <button type="button" className={`page-icon-btn${icon ? '' : ' none'}`} aria-label={icon ? t.memory.iconChange : t.memory.iconAdd} aria-expanded={open} onClick={() => setOpen(!open)}>{icon || '☺'}</button>
      {open && (
        <div className="page-icon-menu" role="dialog" aria-label={t.memory.iconChange}>
          <div className="page-icon-grid">
            {ICONS.map((x) => <button key={x} type="button" aria-pressed={x === icon} onClick={() => pick(x)}>{x}</button>)}
          </div>
          <div className="row">
            <input className="page-icon-own grow" maxLength={ICON_LENGTH} placeholder={t.memory.iconOwn} aria-label={t.memory.iconOwn} onKeyDown={(e) => { if (e.key === 'Enter' && e.currentTarget.value.trim()) pick(e.currentTarget.value.trim()); }} />
            {icon && <button type="button" className="page-icon-clear" onClick={() => pick('')}>{t.memory.iconRemove}</button>}
          </div>
        </div>
      )}
    </span>
  );
}

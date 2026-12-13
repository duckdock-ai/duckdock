import { useCallback, useEffect, useState } from 'react';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { api, onChat } from '../platform/api';
import { useT } from '../platform/i18n';

const MODES = ['read', 'ask', 'auto'] as const;
type Mode = (typeof MODES)[number];
interface Listed { current: string; list: { id: string; mode: string }[] }
const MENU_WIDTH = 300;
const CONVERSATIONS_CHANGED = 'duckdock-conversations';

export function ModeMenu({ projectId, notify }: { projectId: string; notify: (m: string) => void }) {
  const t = useT();
  const [at, setAt] = useState<{ id: string; mode: Mode } | null>(null);
  const load = useCallback(() => api<Listed>(`/projects/${projectId}/conversations`).then((d) => {
    const stored = d.list.find((c) => c.id === d.current)?.mode;
    setAt({ id: d.current, mode: MODES.find((mode) => mode === stored) ?? 'auto' });
  }).catch(() => setAt(null)), [projectId]);
  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener(CONVERSATIONS_CHANGED, again);
    const off = onChat((s) => { if (s.type === 'chat_cleared' && s.project_id === projectId) again(); });
    return () => { window.removeEventListener(CONVERSATIONS_CHANGED, again); off(); };
  }, [load, projectId]);
  if (!at) return null;
  const pick = (mode: Mode) => { setAt({ ...at, mode }); api(`/conversations/${at.id}`, 'PATCH', { mode }).catch((e: Error) => { notify(e.message); void load(); }); };
  return (
    <DropdownMenu
      button={{ label: t.chat.modes[at.mode].title, 'aria-label': t.chat.mode, variant: 'ghost', size: 'sm' }} placement="above" alignment="end" menuWidth={MENU_WIDTH}
      items={MODES.map((mode) => ({ label: `${mode === at.mode ? '✓ ' : ''}${t.chat.modes[mode].title}`, description: t.chat.modes[mode].hint, onClick: () => pick(mode) }))}
    />
  );
}

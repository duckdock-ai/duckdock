import { useCallback, useEffect, useState } from 'react';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { LEAD_MODES, type LeadMode } from '../../../server/src/platform/leadModes.shared';
import { api } from '../platform/api';
import { useT } from '../platform/i18n';

const MODES = LEAD_MODES;
type Mode = LeadMode;
interface Listed { list: { id: string; mode: string; mine: boolean }[] }
const CONVERSATIONS_CHANGED = 'duckdock-conversations';
const modeOf = (value: string | undefined): Mode => MODES.find((mode) => mode === value) ?? 'read';

export function ModeSwitch({ projectId, conversation, notify }: { projectId: string; conversation: string; notify: (m: string) => void }) {
  const t = useT();
  const [mode, setMode] = useState<Mode | null>(null);
  const [mine, setMine] = useState(true);
  const load = useCallback(() => api<Listed>(`/projects/${projectId}/conversations`)
    .then((d) => { const found = d.list.find((c) => c.id === conversation); setMode(modeOf(found?.mode)); setMine(found?.mine !== false); })
    .catch(() => setMode(null)), [projectId, conversation]);
  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener(CONVERSATIONS_CHANGED, again);
    return () => window.removeEventListener(CONVERSATIONS_CHANGED, again);
  }, [load]);
  if (!mode || !conversation) return null;
  const pick = (value: string) => {
    const next = modeOf(value);
    setMode(next);
    api(`/conversations/${conversation}`, 'PATCH', { mode: next }).catch((e: Error) => { notify(e.message); void load(); });
  };
  return (
    <Tooltip content={t.chat.modes[mode].hint} placement="above" hasHoverIndication={false}>
      <span className="mode-switch">
        <SegmentedControl label={t.chat.mode} size="sm" value={mode} onChange={pick} isDisabled={!mine} disabledMessage={t.chat.modeNotYours}>
          {MODES.map((one) => <SegmentedControlItem key={one} value={one} label={t.chat.modes[one].title} />)}
        </SegmentedControl>
      </span>
    </Tooltip>
  );
}

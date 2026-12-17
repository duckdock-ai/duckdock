import { useCallback, useEffect, useState } from 'react';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { LEAD_MODES, nextLeadMode, type LeadMode } from '../../../server/src/platform/leadModes.shared';
import { api } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';

interface Listed { list: { id: string; mode: string; mine: boolean }[] }
const CONVERSATIONS_CHANGED = 'duckdock-conversations';
const modeOf = (value: string | undefined): LeadMode => LEAD_MODES.find((mode) => mode === value) ?? 'read';

const MODE_WORDS: Record<string, LeadMode> = { discuss: 'read', plan: 'ask', do: 'auto' };
export const modeNamed = (t: Dict, word: string): LeadMode | undefined => {
  const said = word.trim().toLowerCase();
  return said ? LEAD_MODES.find((mode) => mode === said || t.chat.modes[mode].title.toLowerCase() === said) ?? MODE_WORDS[said] : undefined;
};

export interface LeadModeState { mode: LeadMode | null; mine: boolean; pick: (value: string) => void; cycle: () => void }

export function useLeadMode(projectId: string, conversation: string, notify: (m: string) => void): LeadModeState {
  const [mode, setMode] = useState<LeadMode | null>(null);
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
  const pick = (value: string) => {
    if (!conversation || !mine) return;
    const next = modeOf(value);
    setMode(next);
    api(`/conversations/${conversation}`, 'PATCH', { mode: next }).catch((e: Error) => { notify(e.message); void load(); });
  };
  return { mode, mine, pick, cycle: () => { if (mode) pick(nextLeadMode(mode)); } };
}

export function ModeSwitch({ lead, conversation }: { lead: LeadModeState; conversation: string }) {
  const t = useT();
  const { mode, mine, pick } = lead;
  if (!mode || !conversation) return null;
  return (
    <Tooltip content={t.chat.modeHint(t.chat.modes[mode].hint)} placement="above" hasHoverIndication={false}>
      <span className="mode-switch">
        <SegmentedControl label={t.chat.mode} size="sm" value={mode} onChange={pick} isDisabled={!mine} disabledMessage={t.chat.modeNotYours}>
          {LEAD_MODES.map((one) => <SegmentedControlItem key={one} value={one} label={t.chat.modes[one].title} />)}
        </SegmentedControl>
      </span>
    </Tooltip>
  );
}

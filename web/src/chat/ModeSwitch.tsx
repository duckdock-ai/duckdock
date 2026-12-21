import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { LEAD_MODES, nextLeadMode, type LeadMode } from '../../../server/src/platform/leadModes.shared';
import { api } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { changeConversations, refreshConversations, useConversationList } from './conversationList';

const modeOf = (value: string | undefined): LeadMode => LEAD_MODES.find((mode) => mode === value) ?? 'read';

const MODE_WORDS: Record<string, LeadMode> = { discuss: 'read', plan: 'ask', do: 'auto' };
export const modeNamed = (t: Dict, word: string): LeadMode | undefined => {
  const said = word.trim().toLowerCase();
  return said ? LEAD_MODES.find((mode) => mode === said || t.chat.modes[mode].title.toLowerCase() === said) ?? MODE_WORDS[said] : undefined;
};

export interface LeadModeState { mode: LeadMode | null; mine: boolean; pick: (value: string) => void; cycle: () => void }

export function useLeadMode(projectId: string, conversation: string, notify: (m: string) => void): LeadModeState {
  const { data, error } = useConversationList(projectId);
  const found = data?.list.find((c) => c.id === conversation);
  const mode = data && !error ? modeOf(found?.mode) : null;
  const mine = found?.mine !== false;
  const pick = (value: string) => {
    if (!conversation || !mine) return;
    const next = modeOf(value);
    changeConversations(projectId, (was) => ({ ...was, list: was.list.map((c) => (c.id === conversation ? { ...c, mode: next } : c)) }));
    api(`/conversations/${conversation}`, 'PATCH', { mode: next }).catch((e: Error) => { notify(e.message); void refreshConversations(); });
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

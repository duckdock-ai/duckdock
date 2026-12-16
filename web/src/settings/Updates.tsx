import { Button } from '@astryxdesign/core/Button';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Switch } from '@astryxdesign/core/Switch';
import { api, type DesktopUpdatePreferences } from '../platform/api';
import { useDesktopUpdates, type DesktopUpdateControl, type UpdateState } from '../platform/desktop';
import { useT, type Dict } from '../platform/i18n';
import { updateOfferOf } from '../platform/updateOffer';
import { SettingGroup, SettingRow } from '../platform/SettingRows';

const CHECK_SETTING = 'desktop_update_check';
const PREVIEW_SETTING = 'desktop_update_preview';
const UPDATE_COMMAND = 'duckdock update';

function stateLine(state: UpdateState, t: Dict): string {
  const words = t.updates;
  switch (state.kind) {
    case 'unconfigured': return words.unconfigured;
    case 'idle': return words.idle;
    case 'checking': return words.checking;
    case 'current': return words.current(new Date(state.checkedAt).toLocaleTimeString(t.time.locale, { hour: '2-digit', minute: '2-digit' }));
    case 'downloading': return words.downloading(state.version, state.percent);
    case 'ready': return words.ready(state.version);
    case 'available': return words.available(state.version);
    case 'failed': return words.failed;
    default: { const unknown: never = state; return unknown; }
  }
}

function UpdateAction({ desktop }: { desktop: DesktopUpdateControl }) {
  const words = useT().updates;
  const { state } = desktop;
  if (state.kind === 'unconfigured') return null;
  if (state.kind === 'ready') return <Button size="sm" variant="primary" label={words.restart} onClick={desktop.apply} />;
  if (state.kind === 'available') return <Button size="sm" variant="primary" label={words.download} onClick={desktop.apply} />;
  if (state.kind === 'downloading') return <div className="update-progress"><ProgressBar label={words.downloading(state.version, state.percent)} isLabelHidden value={state.percent} /></div>;
  return <Button size="sm" label={words.check} isLoading={state.kind === 'checking'} onClick={desktop.check} />;
}

export function UpdateSettings({ preferences, notify }: { preferences: DesktopUpdatePreferences; notify: (m: string) => void }) {
  const t = useT();
  const words = t.updates;
  const desktop = useDesktopUpdates();
  if (!desktop) {
    return (
      <SettingGroup mark="updates" title={words.title}>
        <SettingRow label={words.serverRow} hint={words.serverHint}><code className="update-command">{UPDATE_COMMAND}</code></SettingRow>
      </SettingGroup>
    );
  }
  const save = (key: string, value: string) => { api('/settings', 'PATCH', { [key]: value }).catch((e: Error) => notify(e.message)); };
  const live = desktop.state.kind !== 'unconfigured';
  const unquarantine = updateOfferOf(desktop.state)?.unquarantine;
  return (
    <SettingGroup mark="updates" title={words.title} hint={words.hint}>
      <SettingRow label={desktop.version ? words.version(desktop.version) : words.row} hint={stateLine(desktop.state, t)}><UpdateAction desktop={desktop} /></SettingRow>
      {unquarantine && <SettingRow label={words.unquarantineRow} hint={words.unquarantine}><code className="update-command">{unquarantine}</code></SettingRow>}
      {live && <SettingRow label={words.automatic} hint={words.automaticHint}><Switch label={words.automatic} isLabelHidden value={preferences.automatic} onChange={(on) => save(CHECK_SETTING, on ? 'on' : 'off')} /></SettingRow>}
      {live && <SettingRow label={words.preview} hint={words.previewHint}><Switch label={words.preview} isLabelHidden value={preferences.preview} onChange={(on) => save(PREVIEW_SETTING, on ? 'on' : 'off')} /></SettingRow>}
    </SettingGroup>
  );
}

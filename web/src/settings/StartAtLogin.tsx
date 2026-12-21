import { useEffect, useState } from 'react';
import { Switch } from '@astryxdesign/core/Switch';
import { command } from '../platform/api';
import { useT } from '../platform/i18n';
import { SettingGroup, SettingRow } from '../platform/SettingRows';

interface StartAtLoginState { available: boolean; enabled: boolean; manager: string | null }

export function StartAtLoginSettings({ notify }: { notify: (m: string) => void }) {
  const t = useT();
  const [state, setState] = useState<StartAtLoginState | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { command<StartAtLoginState>('startAtLogin.get').then(setState).catch((e: Error) => notify(e.message)); }, [notify]);
  if (!state?.available) return null;
  const change = (enabled: boolean) => {
    setSaving(true);
    command<{ enabled: boolean }>('startAtLogin.set', { enabled })
      .then((done) => setState({ ...state, enabled: done.enabled }))
      .catch((e: Error) => notify(e.message))
      .finally(() => setSaving(false));
  };
  return (
    <SettingGroup title={t.settings.startTitle}>
      <SettingRow mark="start_at_login" label={t.settings.startAtLogin} hint={t.settings.startAtLoginHint}>
        <Switch label={t.settings.startAtLogin} isLabelHidden value={state.enabled} isDisabled={saving} onChange={change} />
      </SettingRow>
    </SettingGroup>
  );
}

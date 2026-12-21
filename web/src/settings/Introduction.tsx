import { Button } from '@astryxdesign/core/Button';
import { forgetHints } from '../platform/Hint';
import { useT } from '../platform/i18n';
import { SettingGroup, SettingRow } from '../platform/SettingRows';
import { INTRO_AGAIN, putIntroAway, SetupChecklist, useSetup } from '../platform/SetupChecklist';

export function IntroductionSettings({ notify }: { notify: (m: string) => void }) {
  const t = useT();
  const { status, recheck } = useSetup('');
  const again = () => { forgetHints(); putIntroAway(false).then(() => window.dispatchEvent(new Event(INTRO_AGAIN))).catch((e: Error) => notify(e.message)); };
  return (
    <SettingGroup mark="introduction" title={t.firstRun.settingsTitle} hint={t.firstRun.settingsList}>
      <SettingRow label={t.firstRun.settingsAgain} hint={t.firstRun.settingsAgainHint}><Button size="sm" label={t.firstRun.settingsAgain} onClick={again} /></SettingRow>
      {status && <div className="set-free"><SetupChecklist steps={status.steps} onChecked={recheck} /></div>}
    </SettingGroup>
  );
}

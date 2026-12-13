import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import type { DesktopUpdatePreferences } from '../platform/api';
import { useDesktopUpdatePreferences, useDesktopUpdates } from '../platform/desktop';
import { useT } from '../platform/i18n';

const PUT_AWAY = 'duckdock.update-notice-away';

const putAwayKey = (kind: string, version: string) => `${kind}:${version}`;

export function UpdateNotice({ preferences }: { preferences: DesktopUpdatePreferences }) {
  const words = useT().updates;
  useDesktopUpdatePreferences(preferences);
  const desktop = useDesktopUpdates();
  const [away, setAway] = useState(() => localStorage.getItem(PUT_AWAY) ?? '');
  if (!desktop) return null;
  const { state } = desktop;
  if (state.kind !== 'available' && state.kind !== 'ready') return null;
  const key = putAwayKey(state.kind, state.version);
  if (away === key) return null;
  const putAway = () => { localStorage.setItem(PUT_AWAY, key); setAway(key); };
  const ready = state.kind === 'ready';
  return (
    <aside className="update-notice" role="status">
      <div className="update-notice-text">
        <Text weight="semibold">{ready ? words.noticeReady(state.version) : words.noticeAvailable(state.version)}</Text>
        <Text type="supporting" color="secondary">{ready ? words.noticeReadyBody : words.noticeAvailableBody}</Text>
      </div>
      <div className="update-notice-actions">
        <Button size="sm" variant="ghost" label={words.later} onClick={putAway} />
        <Button size="sm" variant="primary" label={ready ? words.restart : words.download} onClick={() => { putAway(); desktop.apply(); }} />
      </div>
    </aside>
  );
}

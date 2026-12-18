import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { NavIcon } from './icons';
import { useT } from './i18n';

export const HINTS = ['modes', 'waiting', 'thread'] as const;
export type HintId = (typeof HINTS)[number];
const SEEN_KEY = 'duckdock.hints-seen';

const seenHints = (): HintId[] => {
  const kept = localStorage.getItem(SEEN_KEY) ?? '';
  return HINTS.filter((one) => kept.split(',').includes(one));
};
export const forgetHints = () => localStorage.removeItem(SEEN_KEY);

export function useHint(id: HintId, ready = true): { shown: boolean; dismiss: () => void } {
  const [shown, setShown] = useState(() => !seenHints().includes(id));
  useEffect(() => {
    if (!shown || !ready) return;
    const seen = seenHints();
    if (!seen.includes(id)) localStorage.setItem(SEEN_KEY, [...seen, id].join(','));
  }, [id, shown, ready]);
  return { shown: shown && ready, dismiss: () => setShown(false) };
}

export function Hint({ id, onDismiss }: { id: HintId; onDismiss: () => void }) {
  const t = useT();
  const words = t.hints[id];
  return (
    <span className="hint" role="note">
      <NavIcon name="sticky" />
      <span className="hint-text"><Text type="supporting" weight="medium">{words.title}</Text><Text type="supporting" color="secondary">{words.text}</Text></span>
      <Button size="sm" variant="ghost" label={t.hints.dismiss} onClick={onDismiss} />
    </span>
  );
}

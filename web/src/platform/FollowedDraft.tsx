import { useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { followDirty, followEdit, followStart, followStored, followTake, type Same } from './followDraft';
import { useT } from './i18n';

export interface FollowedDraft<T> { draft: T; dirty: boolean; incoming: T | null; edit: (draft: T) => void; take: () => void }

export function useFollowedDraft<T>(stored: T, same: Same<T>): FollowedDraft<T> {
  const [state, setState] = useState(() => followStart(stored));
  const [seen, setSeen] = useState(stored);
  let now = state;
  if (!same(seen, stored)) {
    now = followStored(state, stored, same);
    setSeen(stored);
    setState(now);
  }
  return {
    draft: now.draft,
    dirty: followDirty(now, same),
    incoming: now.incoming,
    edit: (draft) => setState((was) => followEdit(was, draft, same)),
    take: () => setState(followTake),
  };
}

export function ChangedMeanwhile({ now, onTake, onKeep }: { now: string; onTake: () => void; onKeep: () => void }) {
  const t = useT();
  return (
    <Banner status="warning" title={t.followed.title} description={now ? t.followed.now(now) : t.followed.lead} collapsible={false}>
      <span className="row">
        <Button size="sm" variant="primary" label={t.followed.take} onClick={onTake} />
        <Button size="sm" variant="secondary" label={t.followed.keep} onClick={onKeep} />
      </span>
    </Banner>
  );
}

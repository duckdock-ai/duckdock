import { useMemo } from 'react';
import type { Dict } from './i18n';
import { usePeopleList } from './people';
import { NO_DECIDER_NAMES, type DeciderNames, type DeciderWords, type ViewerWords } from '../../../server/src/shapes/decider.shared';

export function useDeciderNames(): DeciderNames {
  const listed = usePeopleList();
  return useMemo(() => (listed ? { roles: listed.roles, people: listed.people } : NO_DECIDER_NAMES), [listed]);
}

export const deciderWords = (t: Dict): DeciderWords & ViewerWords => ({ ...t.steps.decider.word, roles: t.people.roles });

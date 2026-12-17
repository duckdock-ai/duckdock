import { useSyncExternalStore } from 'react';
import { api } from './api';
import type { Dict } from './i18n';
import { NO_DECIDER_NAMES, type DeciderNames, type DeciderWords } from '../../../server/src/shapes/decider.shared';

export const PEOPLE_EVENT = 'duckdock-people';
let names: DeciderNames = NO_DECIDER_NAMES;
const listeners = new Set<() => void>();

function load() {
  api<DeciderNames>('/people').then((listed) => { names = { roles: listed.roles, people: listed.people }; }).catch(() => { names = NO_DECIDER_NAMES; }).finally(() => { listeners.forEach((listener) => listener()); });
}

function watch(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) { load(); window.addEventListener(PEOPLE_EVENT, load); }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener(PEOPLE_EVENT, load);
  };
}

export const useDeciderNames = (): DeciderNames => useSyncExternalStore(watch, () => names);

export const deciderWords = (t: Dict): DeciderWords => ({ ...t.steps.decider.word, roles: t.people.roles });

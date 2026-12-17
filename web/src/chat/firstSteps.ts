import { useSyncExternalStore } from 'react';
import { api } from '../platform/api';
import type { Plan } from '../projects/ProcessFile';

export type Reading = { at: 'reading'; files: number } | { at: 'read'; files: number } | { at: 'failed'; detail: string };
export interface FirstSteps { reading: Reading | null; plan: Plan | null }
interface Offer { documents: { on: boolean; globs: string[]; files: { reason: string }[] } }

const NONE: FirstSteps = { reading: null, plan: null };
const steps = new Map<string, FirstSteps>();
const watchers = new Set<() => void>();

const put = (projectId: string, change: Partial<FirstSteps>) => {
  steps.set(projectId, { ...(steps.get(projectId) ?? NONE), ...change });
  for (const watcher of watchers) watcher();
};
const watch = (watcher: () => void) => { watchers.add(watcher); return () => { watchers.delete(watcher); }; };

export const useFirstSteps = (projectId: string): FirstSteps => useSyncExternalStore(watch, () => steps.get(projectId) ?? NONE);

export const keepPlan = (projectId: string, plan: Plan) => put(projectId, { plan });

export const readableOf = (offer: Offer): number => (offer.documents.on ? 0 : offer.documents.files.filter((file) => !file.reason).length);

export async function startReading(projectId: string): Promise<void> {
  const offer = await api<Offer>(`/projects/${projectId}/setup/knowledge`);
  const files = readableOf(offer);
  if (!files) return;
  put(projectId, { reading: { at: 'reading', files } });
  try {
    const done = await api<{ documents: number }>(`/projects/${projectId}/knowledge/documents`, 'PUT', { globs: offer.documents.globs });
    put(projectId, { reading: { at: 'read', files: done.documents } });
  } catch (e) {
    put(projectId, { reading: { at: 'failed', detail: e instanceof Error ? e.message : String(e) } });
  }
}

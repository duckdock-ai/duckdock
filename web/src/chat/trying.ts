import { useSyncExternalStore } from 'react';

export interface Trying { id: string; name: string; draft: string }
let trying: Trying | null = null;
let pendingDraft = '';
let version = 0;
const watchers = new Set<() => void>();
const changed = () => { for (const watch of watchers) watch(); };
const watch = (onChange: () => void) => { watchers.add(onChange); return () => { watchers.delete(onChange); }; };

export function tryPlugin(one: Trying) { trying = one; pendingDraft = one.draft; version += 1; changed(); }
export function askInChat(draft: string) { pendingDraft = draft; version += 1; changed(); }
export function stopTrying() { trying = null; pendingDraft = ''; changed(); }
export function takeDraft(): string { const draft = pendingDraft; pendingDraft = ''; return draft; }
export const useTrying = () => useSyncExternalStore(watch, () => trying);
export const tryingIds = (): string[] => (trying ? [trying.id] : []);
export const useDraftAsked = () => useSyncExternalStore(watch, () => version);

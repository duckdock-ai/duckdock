import { draftAt, useDraft, useReplayTyped, type Owned } from '../platform/drafts';

const TYPED_BY: Record<string, string[]> = { 'memory.save': ['title', 'body'] };
const NONE: string[] = [];

export interface PageReplay { typed: Record<string, unknown>; draft: Owned['draft'] }

export function usePageReplay(pageId: string | undefined): PageReplay | null {
  const replayed = draftAt(useDraft(), 'memory', pageId);
  const keys = replayed ? TYPED_BY[replayed.item.command] ?? NONE : NONE;
  const typed = useReplayTyped(replayed, keys, keys, keys);
  return replayed ? { typed, draft: replayed.draft } : null;
}

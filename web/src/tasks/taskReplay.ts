import { useMemo } from 'react';
import { BRIEF_FIELDS } from '../platform/api';
import { briefKey, withBriefKeys } from './briefKeys';
import { draftOfTask, useDraft, useReplayTyped, type Owned } from '../platform/drafts';

const TYPED_KEYS = ['title', ...BRIEF_FIELDS.map(briefKey), 'description', 'text'];
const TASK_ORDER = [...TYPED_KEYS, 'props', 'criteria'];
export const CHAT_TAB = 'chat';
const TAB_OF: Record<string, string> = { 'task.message': CHAT_TAB };

export interface TaskReplay { typed: Record<string, unknown>; tab: string; draft: Owned['draft'] }

export function useTaskReplay(taskId: string, overview: string): TaskReplay | null {
  const draft = useDraft();
  const replayed = useMemo(() => { const found = draftOfTask(draft, taskId); return found ? { ...found, item: { ...found.item, input: withBriefKeys(found.item.input, BRIEF_FIELDS) } } : null; }, [draft, taskId]);
  const typed = useReplayTyped(replayed, TYPED_KEYS, TASK_ORDER);
  if (!replayed) return null;
  return { typed, tab: TAB_OF[replayed.item.command] ?? overview, draft: replayed.draft };
}

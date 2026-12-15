import { draftOfTask, useDraft, useReplayTyped, type Owned } from '../platform/drafts';

const TYPED_KEYS = ['title', 'description', 'text'];
const TASK_ORDER = [...TYPED_KEYS, 'props', 'criteria'];
export const CHAT_TAB = 'chat';
const TAB_OF: Record<string, string> = { 'task.message': CHAT_TAB };

export interface TaskReplay { typed: Record<string, unknown>; tab: string; draft: Owned['draft'] }

export function useTaskReplay(taskId: string, overview: string): TaskReplay | null {
  const replayed = draftOfTask(useDraft(), taskId);
  const typed = useReplayTyped(replayed, TYPED_KEYS, TASK_ORDER);
  if (!replayed) return null;
  return { typed, tab: TAB_OF[replayed.item.command] ?? overview, draft: replayed.draft };
}

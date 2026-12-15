import { useState } from 'react';
import { draftOfTask, useDraft, useDraftFill } from '../platform/drafts';

const TYPED_KEYS = ['title', 'description', 'text'];
const TASK_ORDER = [...TYPED_KEYS, 'props', 'criteria'];
export const CHAT_TAB = 'chat';
const TAB_OF: Record<string, string> = { 'task.message': CHAT_TAB };

export interface TaskReplay { typed: Record<string, unknown>; tab: string | null; draft: NonNullable<ReturnType<typeof draftOfTask>>['draft'] }

const blankOf = (input: Record<string, unknown>) => Object.fromEntries(TYPED_KEYS.filter((key) => typeof input[key] === 'string').map((key) => [key, '']));

export function useTaskReplay(taskId: string, overview: string): TaskReplay | null {
  const replayed = draftOfTask(useDraft(), taskId);
  const id = replayed?.draft.id ?? '';
  const [typed, setTyped] = useState<{ id: string; values: Record<string, unknown> }>({ id: '', values: {} });
  const values = typed.id === id ? typed.values : replayed ? blankOf(replayed.item.input) : {};
  useDraftFill(replayed ? { fill: replayed.fill, input: replayed.item.input, order: TASK_ORDER } : null, (key, value) => setTyped((was) => ({ id, values: { ...(was.id === id ? was.values : blankOf(replayed?.item.input ?? {})), [key]: value } })));
  if (!replayed) return null;
  return { typed: values, tab: TAB_OF[replayed.item.command] ?? overview, draft: replayed.draft };
}

export const typedText = (replay: TaskReplay | null, key: string): string | undefined => {
  const value = replay?.typed[key];
  return typeof value === 'string' ? value : undefined;
};

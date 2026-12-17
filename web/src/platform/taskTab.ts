import { showTask } from './route';

const SHOW_TAB = 'duckdock-show-task-tab';
export const THREAD_TAB = 'chat';
interface AskedTab { task: string; tab: string }
const asked = new Map<string, string>();

export const DIFF_TAB = 'diff';

export function showTaskTab(projectId: string, taskId: string, tab: string): void {
  asked.set(taskId, tab);
  showTask(projectId, taskId);
  window.dispatchEvent(new CustomEvent<AskedTab>(SHOW_TAB, { detail: { task: taskId, tab } }));
}

export const showTaskThread = (projectId: string, taskId: string): void => showTaskTab(projectId, taskId, THREAD_TAB);

export function takeAskedTab(taskId: string): string | undefined {
  const tab = asked.get(taskId);
  asked.delete(taskId);
  return tab;
}

export function onTaskTab(taskId: string, listener: (tab: string) => void): () => void {
  const heard = (e: Event) => { const { task, tab } = (e as CustomEvent<AskedTab>).detail; if (task === taskId) { asked.delete(task); listener(tab); } };
  window.addEventListener(SHOW_TAB, heard);
  return () => window.removeEventListener(SHOW_TAB, heard);
}

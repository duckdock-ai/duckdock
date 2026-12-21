import { showTask } from './route';

const SHOW_TAB = 'duckdock-show-task-tab';
export const THREAD_TAB = 'chat';
const asked = new Map<string, string>();

export const DIFF_TAB = 'diff';
export const REPORT_TAB = 'report';
const SHOW_SPOT = 'duckdock-show-report-spot';
const spots = new Map<string, string>();

export function showTaskTab(projectId: string, taskId: string, tab: string): void {
  asked.set(taskId, tab);
  showTask(projectId, taskId);
  window.dispatchEvent(new Event(SHOW_TAB));
}

export const showTaskThread = (projectId: string, taskId: string): void => showTaskTab(projectId, taskId, THREAD_TAB);

export function takeAskedTab(taskId: string): string | undefined {
  const tab = asked.get(taskId);
  asked.delete(taskId);
  return tab;
}

export function onTaskTab(taskId: string, listener: (tab: string) => void): () => void {
  const heard = () => { const tab = takeAskedTab(taskId); if (tab !== undefined) listener(tab); };
  window.addEventListener(SHOW_TAB, heard);
  return () => window.removeEventListener(SHOW_TAB, heard);
}

export function showReportSpot(projectId: string, taskId: string, spot: string): void {
  spots.set(taskId, spot);
  showTaskTab(projectId, taskId, REPORT_TAB);
  window.dispatchEvent(new Event(SHOW_SPOT));
}

export function takeReportSpot(taskId: string): string {
  const spot = spots.get(taskId) ?? '';
  spots.delete(taskId);
  return spot;
}

export function onReportSpot(taskId: string, listener: (spot: string) => void): () => void {
  const heard = () => { const spot = spots.get(taskId); if (spot === undefined) return; spots.delete(taskId); listener(spot); };
  window.addEventListener(SHOW_SPOT, heard);
  return () => window.removeEventListener(SHOW_SPOT, heard);
}

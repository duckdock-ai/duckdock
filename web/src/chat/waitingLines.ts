interface Line { id: number; role: string; text: string }

export interface WaitingTask { id: string; title: string; kind: string }
export function waitingOf(text: string): WaitingTask[] {
  try {
    const parsed: unknown = JSON.parse(text);
    const tasks = parsed && typeof parsed === 'object' && 'tasks' in parsed && Array.isArray(parsed.tasks) ? parsed.tasks as unknown[] : [];
    return tasks.flatMap((x) => (x && typeof x === 'object' && 'id' in x && 'title' in x && typeof x.id === 'string' && typeof x.title === 'string' ? [{ id: x.id, title: x.title, kind: 'kind' in x && typeof x.kind === 'string' ? x.kind : '' }] : []));
  } catch { return []; }
}
export interface WaitingNow { at: number; tasks: WaitingTask[] }
export function waitingNow(lines: Line[]): WaitingNow | null {
  const byTask = new Map<string, WaitingTask>();
  let at = 0;
  for (const line of lines) {
    if (line.role !== 'waiting') continue;
    at = line.id;
    for (const task of waitingOf(line.text)) { byTask.delete(task.id); byTask.set(task.id, task); }
  }
  return at ? { at, tasks: [...byTask.values()] } : null;
}

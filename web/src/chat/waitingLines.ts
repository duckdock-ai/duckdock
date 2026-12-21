interface Line { id: number; role: string; text: string }

export interface WaitingTask { id: string; title: string; kind: string }
export function waitingOf(text: string): WaitingTask[] {
  try {
    const parsed: unknown = JSON.parse(text);
    const tasks = parsed && typeof parsed === 'object' && 'tasks' in parsed && Array.isArray(parsed.tasks) ? parsed.tasks as unknown[] : [];
    return tasks.flatMap((x) => (x && typeof x === 'object' && 'id' in x && 'title' in x && typeof x.id === 'string' && typeof x.title === 'string' ? [{ id: x.id, title: x.title, kind: 'kind' in x && typeof x.kind === 'string' ? x.kind : '' }] : []));
  } catch { return []; }
}
export function lastWaitingLines(lines: Line[]): Map<string, number> {
  const latest = new Map<string, number>();
  for (const line of lines) if (line.role === 'waiting') for (const task of waitingOf(line.text)) latest.set(task.id, line.id);
  return latest;
}

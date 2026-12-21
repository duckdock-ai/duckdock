export const QUEUE_WAITS = ['slot', 'machine', 'memory', 'alone', 'needs', 'overlap'] as const;
export type QueueWaitKind = (typeof QUEUE_WAITS)[number];
export interface QueueWait { kind: QueueWaitKind; task_id?: string; title?: string }

const isKind = (value: unknown): value is QueueWaitKind => QUEUE_WAITS.some((kind) => kind === value);
const text = (value: unknown, key: string): string | undefined => { const one: unknown = value && typeof value === 'object' ? Reflect.get(value, key) : undefined; return typeof one === 'string' ? one : undefined; };
export function queueWaitOf(task: { waits_on?: string; status: string }): QueueWait | null {
  if (task.status !== 'ready' || !task.waits_on) return null;
  let value: unknown;
  try { value = JSON.parse(task.waits_on); } catch { return null; }
  const kind = text(value, 'kind');
  if (!isKind(kind)) return null;
  const id = text(value, 'task_id');
  const title = text(value, 'title');
  return { kind, ...(id ? { task_id: id } : {}), ...(title ? { title } : {}) };
}
export const queueWaitText = (wait: QueueWait | null): string => (wait ? JSON.stringify(wait) : '');

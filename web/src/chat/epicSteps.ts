export type EpicStep = 'done' | 'running' | 'waiting' | 'ready' | 'later';
export interface EpicTask { id: string; status: string; waiting?: object | null; parent_id?: string | null; archived?: number | null; created: number; kind?: string; conversation_id?: string | null }
const UNDER_WAY = new Set<EpicStep>(['running', 'waiting', 'ready']);

export function epicStep(task: EpicTask): EpicStep {
  if (task.status === 'done') return 'done';
  if (task.waiting || task.status === 'review' || task.status === 'blocked') return 'waiting';
  if (task.status === 'running') return 'running';
  return task.status === 'ready' ? 'ready' : 'later';
}

export const epicTasks = <T extends EpicTask>(epic: Pick<EpicTask, 'id'>, tasks: T[]): T[] => tasks.filter((task) => task.parent_id === epic.id && !task.archived).sort((a, b) => a.created - b.created);

export function epicUnderWay(epic: Pick<EpicTask, 'id'>, tasks: EpicTask[]): boolean {
  const steps = epicTasks(epic, tasks).map(epicStep);
  return steps.some((step) => UNDER_WAY.has(step)) && !steps.every((step) => step === 'done');
}

export function conversationEpics<T extends EpicTask>(tasks: T[], conversation: string | null): T[] {
  if (!conversation) return [];
  const asked = (task: EpicTask) => task.conversation_id === conversation;
  return tasks.filter((task) => task.kind === 'epic' && !task.archived && (asked(task) || epicTasks(task, tasks).some(asked)) && epicUnderWay(task, tasks));
}

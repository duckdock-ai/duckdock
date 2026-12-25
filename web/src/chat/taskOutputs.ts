import { useQueries } from '@tanstack/react-query';
import type { TaskOutputs } from '../../../server/src/chat/outputs.shared';
import { command, type Task } from '../platform/api';
import { useToldFailure } from '../platform/lists';
import { askedTogether } from './askedTogether';

type Stamped = Pick<Task, 'id' | 'updated'>;
const OUTPUTS_KEY = 'task-outputs';
export const NO_OUTPUTS: TaskOutputs = { pages: [], files: [], pictures: [] };
export const madeAnything = (made: TaskOutputs) => made.pages.length > 0 || made.files.length > 0 || made.pictures.some((picture) => picture.how === 'made');

const outputsOf = askedTogether((ids) => command<Record<string, TaskOutputs>>('task.outputs', { ids }), NO_OUTPUTS);

export function useTaskOutputs(tasks: readonly Stamped[], notify: (m: string) => void): (id: string) => TaskOutputs {
  const results = useQueries({ queries: tasks.map((task) => ({ queryKey: [OUTPUTS_KEY, task.id, task.updated], queryFn: () => outputsOf(task.id), staleTime: Infinity })) });
  useToldFailure(results.find((result) => result.error)?.error ?? null, notify);
  const byId = new Map(tasks.map((task, i) => [task.id, results[i]?.data]));
  return (id) => byId.get(id) ?? NO_OUTPUTS;
}

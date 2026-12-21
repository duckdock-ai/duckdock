import { useEffect, useState } from 'react';
import type { TaskOutputs } from '../../../server/src/chat/outputs.shared';
import { command, type Task } from '../platform/api';

type Stamped = Pick<Task, 'id' | 'updated'>;
const known = new Map<string, TaskOutputs>();
const KEY_JOIN = ',';
const KEY_PART = ':';
const keyOf = (task: Stamped) => `${task.id}${KEY_PART}${task.updated}`;
export const NO_OUTPUTS: TaskOutputs = { pages: [], files: [] };
export const madeAnything = (made: TaskOutputs) => made.pages.length > 0 || made.files.length > 0;

export function useTaskOutputs(tasks: readonly Stamped[]): (id: string) => TaskOutputs {
  const [, setLoaded] = useState(0);
  const asked = tasks.map(keyOf).filter((key) => !known.has(key)).join(KEY_JOIN);
  useEffect(() => {
    if (!asked) return undefined;
    let alive = true;
    const keys = asked.split(KEY_JOIN);
    const idOf = (key: string) => key.split(KEY_PART)[0] ?? '';
    command<Record<string, TaskOutputs>>('task.outputs', { ids: keys.map(idOf) }).then((got) => {
      for (const key of keys) known.set(key, got[idOf(key)] ?? NO_OUTPUTS);
      if (alive) setLoaded((n) => n + 1);
    }, () => undefined);
    return () => { alive = false; };
  }, [asked]);
  const stamps = new Map(tasks.map((task) => [task.id, keyOf(task)]));
  return (id) => known.get(stamps.get(id) ?? '') ?? NO_OUTPUTS;
}

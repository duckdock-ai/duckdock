export const AUTONOMOUS = 'autonomous';
export const STARTED_ORIGIN = 'start';
type AutonomySource = 'task' | 'epic';
interface Governed { autonomy?: string; parent_id?: string | null }

export function governingOf<T extends Governed>(task: T, epicOf: (id: string) => T | undefined): T | undefined {
  if (task.autonomy) return task;
  const epic = task.parent_id ? epicOf(task.parent_id) : undefined;
  return epic?.autonomy ? epic : undefined;
}

export function autonomousBy<T extends Governed>(task: T, epicOf: (id: string) => T | undefined): AutonomySource | null {
  const governing = governingOf(task, epicOf);
  if (governing?.autonomy !== AUTONOMOUS) return null;
  return governing === task ? 'task' : 'epic';
}

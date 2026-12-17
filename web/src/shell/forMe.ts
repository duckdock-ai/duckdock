export type Scope = 'mine' | 'team';
interface Counted { project_id: string; status: string; kind?: string | undefined; archived?: number | null | undefined; waiting?: { people: string[] } | null | undefined; author?: string | undefined }

export const concerns = (task: Pick<Counted, 'waiting' | 'author'>, me: string | null, scope: Scope): boolean => {
  if (!me || scope === 'team') return true;
  if (task.waiting) return !task.waiting.people.length || task.waiting.people.includes(me);
  return !task.author || task.author === me;
};

const isWork = (task: Counted) => !task.archived && task.kind !== 'epic';

export const waitingOnMe = (tasks: Counted[], me: string | null): number => tasks.filter((task) => isWork(task) && task.waiting && concerns(task, me, 'mine')).length;

export interface ProjectCounts { project_id: string; running: number; waiting: number; stuck: number }
export const NO_COUNTS = { running: 0, waiting: 0, stuck: 0 };

export function acrossProjects(tasks: Counted[], me: string | null): { total: Omit<ProjectCounts, 'project_id'>; projects: ProjectCounts[] } {
  const by = new Map<string, ProjectCounts>();
  for (const task of tasks.filter(isWork)) {
    const running = task.status === 'running';
    const stuck = task.status === 'blocked' && concerns(task, me, 'mine');
    const waiting = !stuck && !!task.waiting && concerns(task, me, 'mine');
    if (!running && !stuck && !waiting) continue;
    const counts = by.get(task.project_id) ?? { project_id: task.project_id, ...NO_COUNTS };
    by.set(task.project_id, { ...counts, running: counts.running + Number(running), waiting: counts.waiting + Number(waiting), stuck: counts.stuck + Number(stuck) });
  }
  const projects = [...by.values()];
  const total = projects.reduce((sum, one) => ({ running: sum.running + one.running, waiting: sum.waiting + one.waiting, stuck: sum.stuck + one.stuck }), NO_COUNTS);
  return { total, projects };
}

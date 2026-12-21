interface Signed { project_id: string; archived?: number | null; updated: number }

export const tasksSignature = (tasks: Signed[], projectId: string): string => {
  const live = tasks.filter((task) => task.project_id === projectId && !task.archived);
  return `${live.length}:${live.reduce((latest, task) => Math.max(latest, task.updated), 0)}`;
};

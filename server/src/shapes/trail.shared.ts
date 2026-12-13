export interface Trail { before: string[]; shown: string | null; followed: boolean }
export const NO_TRAIL: Trail = { before: [], shown: null, followed: false };
export const MAX_TRAIL = 8;

export function arrived(trail: Trail, task: string): Trail {
  if (task === trail.shown) return { ...trail, followed: false };
  const known = trail.before.indexOf(task);
  if (known >= 0) return { before: trail.before.slice(0, known), shown: task, followed: false };
  const before = trail.followed && trail.shown ? [...trail.before, trail.shown].slice(-MAX_TRAIL) : [];
  return { before, shown: task, followed: false };
}

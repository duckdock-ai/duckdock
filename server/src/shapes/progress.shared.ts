const MOVING = ['ready', 'running'] as const;
const STANDING = ['backlog', 'blocked'] as const;
const FINISHED = 'done';

type Stage = (typeof MOVING)[number] | (typeof STANDING)[number] | typeof FINISHED | 'review';
const among = (set: readonly string[], status: Stage) => set.includes(status);

export const isMoving = (status: Stage) => among(MOVING, status);
export const isStanding = (status: Stage) => among(STANDING, status);
export const isFinished = (status: Stage) => status === FINISHED;

export const TASK_STATES = ['backlog', 'ready', 'running', 'review', 'blocked', 'done'] as const;
export type TaskState = (typeof TASK_STATES)[number];
export const isTaskState = (value: unknown): value is TaskState => TASK_STATES.some((state) => state === value);

export const NAMED_BY_STEP: readonly TaskState[] = ['ready', 'running', 'review'];
export const SHOWS_STEP: readonly TaskState[] = [...NAMED_BY_STEP, 'blocked'];
export const namedByStep = (state: TaskState): boolean => NAMED_BY_STEP.includes(state);
export const showsStep = (state: TaskState): boolean => SHOWS_STEP.includes(state);

export const STATUS_COLORS = ['gray', 'blue', 'orange', 'purple', 'green', 'red', 'yellow'];
export interface ProjectStatus { id: string; name: string; color: string; state: TaskState }
export const stepStatus = (list: ProjectStatus[], step: { status?: string | undefined }): ProjectStatus | undefined => (step.status ? list.find((status) => status.id === step.status) : undefined);

export const RELEASE_WAITS: readonly TaskState[] = ['review', 'done'];
const PLAIN_TASK = 'task';
export interface Releasable { kind?: string | undefined; archived?: number | null | undefined; release_id?: string | null | undefined; status: TaskState }
export const releasable = (task: Releasable, holdsOthers: boolean): boolean => (task.kind ?? PLAIN_TASK) === PLAIN_TASK && !task.archived && !task.release_id && RELEASE_WAITS.includes(task.status) && !holdsOthers;

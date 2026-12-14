export const TASK_EVENTS = {
  'task.created': [],
  'task.moved': ['from', 'to'],
  'task.waits': [],
  'step.finished': ['step', 'kind', 'outcome'],
  'evidence.recorded': ['kind', 'status', 'source'],
  'evidence.outdated': ['records'],
  'decision.made': ['kind', 'decider', 'by'],
  'run.over': ['how'],
  'task.failed': ['reason'],
  'schedule.fired': ['trigger'],
  'service.event': ['trigger', 'key'],
} as const satisfies Record<string, readonly string[]>;

export type TaskEventName = keyof typeof TASK_EVENTS;
export const TASK_EVENT_NAMES: readonly TaskEventName[] = ['task.created', 'task.moved', 'task.waits', 'step.finished', 'evidence.recorded', 'evidence.outdated', 'decision.made', 'run.over', 'task.failed', 'schedule.fired', 'service.event'];
export const isTaskEvent = (value: string): value is TaskEventName => TASK_EVENT_NAMES.some((one) => one === value);
export const eventFields = (name: string): readonly string[] => (isTaskEvent(name) ? TASK_EVENTS[name] : []);

export const TASK_EVENTS = {
  'task.created': [],
  'task.moved': ['from', 'to', 'by'],
  'task.waits': [],
  'step.finished': ['step', 'kind', 'outcome'],
  'fork.started': ['step', 'branches'],
  'branch.arrived': ['join', 'outcome'],
  'evidence.recorded': ['kind', 'status', 'source'],
  'evidence.outdated': ['records'],
  'decision.made': ['kind', 'decider', 'by'],
  'task.scored': ['outcome', 'returns', 'cost', 'agent', 'agent_first_time'],
  'run.over': ['how'],
  'task.failed': ['reason'],
  'run.failed': ['failure', 'error', 'fingerprint'],
  'hold.repeated': ['reason', 'repeats', 'text'],
  'schedule.fired': ['trigger'],
  'service.event': ['trigger', 'key'],
  'pull_request.changed': ['number', 'state', 'review', 'checks', 'comments', 'threads', 'mergeable', 'head'],
  'lesson.kept': ['source', 'place', 'title', 'text', 'seen'],
  'review.repeated': ['kind', 'pulls', 'samples'],
  'overlap.found': ['other', 'title', 'files'],
  'base.moved': ['landed', 'title', 'files', 'step'],
} as const satisfies Record<string, readonly string[]>;

export type TaskEventName = keyof typeof TASK_EVENTS;
export const TASK_EVENT_NAMES: readonly TaskEventName[] = ['task.created', 'task.moved', 'task.waits', 'step.finished', 'fork.started', 'branch.arrived', 'evidence.recorded', 'evidence.outdated', 'decision.made', 'task.scored', 'run.over', 'task.failed', 'run.failed', 'hold.repeated', 'schedule.fired', 'service.event', 'pull_request.changed', 'lesson.kept', 'review.repeated', 'overlap.found', 'base.moved'];
export const isTaskEvent = (value: string): value is TaskEventName => TASK_EVENT_NAMES.some((one) => one === value);
export const eventFields = (name: string): readonly string[] => (isTaskEvent(name) ? TASK_EVENTS[name] : []);

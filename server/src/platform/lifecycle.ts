import { outsideRecording, type PersonRef } from './command.js';
import { TASK_EVENT_NAMES, type TaskEventName } from '../shapes/taskEvents.shared.js';
import type { BaseMove } from '../map/mapShapes.shared.js';

export interface Lifecycle {
  runOver: { taskId: string; how: 'done' | 'stopped' | 'deleted' };
  taskFailed: { taskId: string; reason: string };
  leadAnswered: { conversationId: string; sender?: PersonRef };
  agentRunOver: { taskId: string; calls: number; readOnly: boolean; learns: boolean; ok: boolean; saved: boolean };
  queueChanged: Record<string, never>;
  waitsForPerson: { taskId: string };
  pullPushed: { site: string; repo: string };
  taskCreated: { taskId: string };
  taskMoved: { taskId: string; from: string; to: string; by: string };
  stepFinished: { taskId: string; step: string; kind: string; outcome: string };
  forkStarted: { taskId: string; step: string; branches: number };
  branchArrived: { taskId: string; join: string; outcome: string };
  evidenceRecorded: { taskId: string; kind: string; status: string; source: string };
  evidenceOutdated: { taskId: string; records: number };
  decisionMade: { taskId: string; kind: string; decider: string; by: string };
  taskScored: { taskId: string; outcome: string; returns: number; cost: number; agent: string; agent_first_time: number };
  scheduleFired: { taskId: string; trigger: string };
  serviceEvent: { taskId: string; trigger: string; key: string };
  pullChanged: { taskId: string; number: number; state: string; review: string; checks: string; comments: number; threads: number; mergeable: string; head: string };
  reviewRepeated: { taskId: string; kind: string; pulls: number; samples: string };
  askAnswered: { askId: string };
  runFailed: { taskId: string; failure: string; error: string; fingerprint: string };
  systemProblem: { problemId: string; projectId: string; what: string; tasks: number; opened: boolean };
  systemProblemLifted: { problemId: string; projectId: string; by: string };
  holdRepeated: { taskId: string; reason: string; repeats: number; text: string };
  deliveryFailed: { id: number; person: string; kind: string };
  lessonKept: { taskId: string; source: 'finding' | 'lesson'; place: string; title: string; text: string; seen: number };
  changeKept: { id: number; command: string; by: string; tables: string[] };
  rowsForgotten: { table: string; rows: Record<string, unknown>[] };
  rowsRestored: { table: string; keys: Record<string, unknown>[] };
  filesTouched: { taskId: string };
  overlapFound: { taskId: string; other: string; title: string; files: string };
  taskBehind: { taskId: string; landed: string; title: string; files: string; step: string };
  rowsPutBack: { table: string; rows: { key: Record<string, unknown>; before: Record<string, unknown> | null; after: Record<string, unknown> | null }[] };
  baseMoved: { projectId: string; by: BaseMove };
}
type Handler<K extends keyof Lifecycle> = (event: Lifecycle[K]) => void;
const handlers: { [K in keyof Lifecycle]: Handler<K>[] } = {
  runOver: [], taskFailed: [], agentRunOver: [], leadAnswered: [], queueChanged: [], waitsForPerson: [], pullPushed: [],
  taskCreated: [], taskMoved: [], stepFinished: [], forkStarted: [], branchArrived: [], evidenceRecorded: [], evidenceOutdated: [], decisionMade: [], taskScored: [], scheduleFired: [], serviceEvent: [], pullChanged: [], reviewRepeated: [], askAnswered: [], lessonKept: [], runFailed: [], holdRepeated: [], deliveryFailed: [], systemProblem: [], systemProblemLifted: [], changeKept: [], rowsForgotten: [], rowsRestored: [], rowsPutBack: [], baseMoved: [], filesTouched: [], overlapFound: [], taskBehind: [],
};
export const queueChanged = () => announce('queueChanged', {});

export function when<K extends keyof Lifecycle>(name: K, handler: Handler<K>): void {
  handlers[name].push(handler);
}

export function announce<K extends keyof Lifecycle>(name: K, event: Lifecycle[K]): void {
  outsideRecording(() => {
    for (const handler of handlers[name]) {
      try { handler(event); } catch (e) { console.error(`duckdock ${name} handler failed:`, e instanceof Error ? e.message : String(e)); }
    }
  });
}

type TaskKey = { [K in keyof Lifecycle]: Lifecycle[K] extends { taskId: string } ? K : never }[keyof Lifecycle];
const PUBLIC: Record<TaskEventName, TaskKey> = {
  'task.created': 'taskCreated', 'task.moved': 'taskMoved', 'task.waits': 'waitsForPerson', 'step.finished': 'stepFinished', 'fork.started': 'forkStarted', 'branch.arrived': 'branchArrived',
  'evidence.recorded': 'evidenceRecorded', 'evidence.outdated': 'evidenceOutdated', 'decision.made': 'decisionMade', 'task.scored': 'taskScored',
  'run.over': 'runOver', 'task.failed': 'taskFailed', 'schedule.fired': 'scheduleFired', 'service.event': 'serviceEvent', 'pull_request.changed': 'pullChanged', 'lesson.kept': 'lessonKept', 'review.repeated': 'reviewRepeated', 'run.failed': 'runFailed', 'hold.repeated': 'holdRepeated', 'overlap.found': 'overlapFound', 'base.moved': 'taskBehind',
};

export type TaskEventFields = Record<string, string | number>;
const fieldsOf = (event: object): TaskEventFields => Object.fromEntries(Object.entries(event).filter(([key, value]) => key !== 'taskId' && (typeof value === 'string' || typeof value === 'number')));

export function whenTaskEvent(handler: (name: TaskEventName, taskId: string, fields: TaskEventFields) => void): void {
  for (const name of TASK_EVENT_NAMES) when(PUBLIC[name], (event) => handler(name, event.taskId, fieldsOf(event)));
}

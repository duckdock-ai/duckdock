export const TASK_PROJECT = 'task.project';
export const LENT_VALUES = ['task.step', 'task.delivers', 'gate.state', 'task.score', 'task.score.returns', 'task.score.cost', 'task.open'] as const;
export type LentValue = (typeof LENT_VALUES)[number];
export const BRIEF_VALUES = ['task.objective', 'task.deliver', 'task.scope', 'task.check'] as const;
export const TASK_VALUES = ['task.id', 'task.title', 'task.description', ...BRIEF_VALUES, 'task.branch', TASK_PROJECT, 'task.status', 'task.criteria', ...LENT_VALUES, 'report', 'previous'] as const;
export const HAS_VALUE = 'task.has';
export const SAME_FAILURES_VALUE = 'task.same_failures';
export const DEFAULT_FAILURE_MINUTES = 60;
export const sameFailuresPlace = (minutes: number): string => placeOf(`${SAME_FAILURES_VALUE}.${minutes}`);
export const hasPlace = (kind: string): string => placeOf(`${HAS_VALUE}.${kind}`);
export const STEP_VALUE = 'step';
export const INPUT_VALUE = 'task.inputs';
export const PROP_VALUE = 'task.props';
export const inputPlace = (id: string): string => placeOf(`${INPUT_VALUE}.${id}`);
export const propPlace = (id: string): string => placeOf(`${PROP_VALUE}.${id}`);
export const placeOf = (id: string): string => `{{${id}}}`;
export const stepPlace = (name: string, path?: string): string => placeOf([STEP_VALUE, name, ...(path ? [path] : [])].join('.'));
export interface AnswerField { path: string; sample: string }
export interface Tried { passed: boolean; status: number; sent: string; answer: string; fields: AnswerField[] }
export interface StepAnswer { name: string; fields: AnswerField[] }
export const EVENT_VALUE = 'event';
export const eventPlace = (path: string): string => placeOf(`${EVENT_VALUE}.${path}`);

export const EVIDENCE_VALUE = 'evidence';
export const EVIDENCE_FIELDS = ['status', 'open'] as const;
export const EVIDENCE_DATA = 'data';
export type EvidenceField = (typeof EVIDENCE_FIELDS)[number];
export const evidencePlace = (kind: string, field: EvidenceField): string => placeOf(`${EVIDENCE_VALUE}.${kind}.${field}`);

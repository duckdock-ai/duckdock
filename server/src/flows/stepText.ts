import { taskValues } from '../fields/taskExtensions.js';
import { flowStore, getTask, lastEndedRun, taskBrief, taskCriteria, taskReport, tasksFailedWith, type FlowStep, type Task } from '../db.js';
import { stepValue, type FinishedStep } from './stepField.js';
import { EVIDENCE_DATA, EVIDENCE_FIELDS, EVIDENCE_VALUE, HAS_VALUE, INPUT_VALUE, PROP_VALUE, SAME_FAILURES_VALUE, STEP_VALUE, TASK_VALUES, type LentValue } from '../shapes/stepValues.shared.js';
import { MINUTE_MS } from '../platform/units.js';
import { evidenceValue } from './evidence.js';
import { taskInputs, valueText } from '../fields/inputFiles.js';

const escaped = (id: string) => id.replace('.', '\\.');
const EVIDENCE_PLACE = `${EVIDENCE_VALUE}\\.[a-z][a-z0-9_]*\\.(?:${EVIDENCE_FIELDS.join('|')}|${EVIDENCE_DATA}\\.[a-z][a-z0-9_]*)`;
const HAS_PLACE = `${escaped(HAS_VALUE)}\\.[a-z][a-z0-9_]*`;
const SAME_FAILURES_PLACE = `${escaped(SAME_FAILURES_VALUE)}\\.\\d+`;
const PLACE = new RegExp(`\\{\\{(${TASK_VALUES.map(escaped).join('|')}|${SAME_FAILURES_PLACE}|${HAS_PLACE}|${escaped(INPUT_VALUE)}\\.[\\w-]+|${escaped(PROP_VALUE)}\\.[\\w-]+(?:\\.[\\w-]+)?|${EVIDENCE_PLACE}|${STEP_VALUE}\\.[^.{}]+(?:\\.[\\w.-]+)?)\\}\\}`, 'g');

const lent = new Map<string, (task: Task) => string>();
let hasStep: (task: Task, kind: string) => string = () => '';
export function lendValue(name: LentValue, value: (task: Task) => string): void { lent.set(name, value); }
export function lendHas(value: (task: Task, kind: string) => string): void { hasStep = value; }

function sameFailures(task: Task, minutes: number): string {
  const fingerprint = lastEndedRun(task.id)?.fingerprint;
  return fingerprint ? String(tasksFailedWith(fingerprint, Date.now() - minutes * MINUTE_MS).length) : '0';
}

export interface TrialTask extends Task { trial: FinishedStep[] }
const finished = (task: Task): FlowStep[] => (task.run_id ? flowStore.steps(task.run_id).filter((step: FlowStep) => step.status === 'done') : []);
const forkedFrom = (task: Task): Task | undefined => (task.lane && task.called_by ? getTask(task.called_by) : undefined);
const doneSteps = (task: Task | TrialTask): FinishedStep[] => {
  if ('trial' in task) return task.trial;
  const parent = forkedFrom(task);
  return [...(parent ? finished(parent).filter((step) => step.started <= task.created) : []), ...finished(task)];
};

export function withTask(text: string, task: Task | null, shape: (value: string) => string = (value) => value): string {
  if (!task) return text.replace(PLACE, '');
  const values: Record<string, () => string> = {
    'task.id': () => task.id, 'task.title': () => task.title, 'task.status': () => task.status, 'task.criteria': () => String(taskCriteria(task).length), 'task.description': () => task.description, 'task.objective': () => taskBrief(task).objective, 'task.deliver': () => taskBrief(task).deliver, 'task.scope': () => taskBrief(task).scope, 'task.check': () => taskBrief(task).check, 'task.branch': () => task.branch ?? '', 'task.project': () => task.project_id,
    report: () => taskReport(task).work?.summary ?? '', previous: () => doneSteps(task).at(-1)?.note ?? '',
  };
  const named = (key: string): string => {
    if (key.startsWith(`${INPUT_VALUE}.`)) return valueText(task.project_id, taskInputs(task)[key.slice(INPUT_VALUE.length + 1)]);
    if (key.startsWith(`${PROP_VALUE}.`)) return valueText(task.project_id, taskValues(task)[key.slice(PROP_VALUE.length + 1)]);
    if (key.startsWith(`${EVIDENCE_VALUE}.`)) return evidenceValue(task.id, key.slice(EVIDENCE_VALUE.length + 1));
    if (key.startsWith(`${HAS_VALUE}.`)) return hasStep(task, key.slice(HAS_VALUE.length + 1));
    if (key.startsWith(`${SAME_FAILURES_VALUE}.`)) return sameFailures(task, Number(key.slice(SAME_FAILURES_VALUE.length + 1)));
    const borrowed = lent.get(key);
    if (borrowed) return borrowed(task);
    return key.startsWith(`${STEP_VALUE}.`) ? stepValue(doneSteps(task), key) : values[key]?.() ?? '';
  };
  return text.replace(PLACE, (_, key: string) => shape(named(key)));
}

const WHOLE_PLACE = new RegExp(`^${PLACE.source}$`);
export const knownPlace = (key: string): boolean => WHOLE_PLACE.test(`{{${key}}}`);

import { taskValues } from '../fields/taskExtensions.js';
import { flowStore, taskReport, type FlowStep, type Task } from '../db.js';
import { stepValue, type FinishedStep } from './stepField.js';
import { EVIDENCE_DATA, EVIDENCE_FIELDS, EVIDENCE_VALUE, INPUT_VALUE, PROP_VALUE, STEP_VALUE, TASK_VALUES } from '../shapes/stepValues.shared.js';
import { evidenceValue } from './evidence.js';
import { taskInputs, valueText } from '../fields/inputFiles.js';

const escaped = (id: string) => id.replace('.', '\\.');
const EVIDENCE_PLACE = `${EVIDENCE_VALUE}\\.[a-z][a-z0-9_]*\\.(?:${EVIDENCE_FIELDS.join('|')}|${EVIDENCE_DATA}\\.[a-z][a-z0-9_]*)`;
const PLACE = new RegExp(`\\{\\{(${TASK_VALUES.map(escaped).join('|')}|${escaped(INPUT_VALUE)}\\.[\\w-]+|${escaped(PROP_VALUE)}\\.[\\w-]+(?:\\.[\\w-]+)?|${EVIDENCE_PLACE}|${STEP_VALUE}\\.[^.{}]+(?:\\.[\\w.-]+)?)\\}\\}`, 'g');

export interface TrialTask extends Task { trial: FinishedStep[] }
const doneSteps = (task: Task | TrialTask): FinishedStep[] => {
  if ('trial' in task) return task.trial;
  return task.run_id ? flowStore.steps(task.run_id).filter((step: FlowStep) => step.status === 'done') : [];
};

export function withTask(text: string, task: Task | null, shape: (value: string) => string = (value) => value): string {
  if (!task) return text.replace(PLACE, '');
  const values: Record<string, () => string> = {
    'task.id': () => task.id, 'task.title': () => task.title, 'task.description': () => task.description, 'task.branch': () => task.branch ?? '', 'task.project': () => task.project_id,
    report: () => taskReport(task).work?.summary ?? '', previous: () => doneSteps(task).at(-1)?.note ?? '',
  };
  const named = (key: string): string => {
    if (key.startsWith(`${INPUT_VALUE}.`)) return valueText(task.project_id, taskInputs(task)[key.slice(INPUT_VALUE.length + 1)]);
    if (key.startsWith(`${PROP_VALUE}.`)) return valueText(task.project_id, taskValues(task)[key.slice(PROP_VALUE.length + 1)]);
    if (key.startsWith(`${EVIDENCE_VALUE}.`)) return evidenceValue(task.id, key.slice(EVIDENCE_VALUE.length + 1));
    return key.startsWith(`${STEP_VALUE}.`) ? stepValue(doneSteps(task), key) : values[key]?.() ?? '';
  };
  return text.replace(PLACE, (_, key: string) => shape(named(key)));
}

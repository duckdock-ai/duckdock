import type { Stage, Task } from '../db.js';
import { m } from '../platform/i18n.js';
import { casesOf, checksOf, COMBINE, ELSE, NO, passes, type Combine } from '../shapes/condition.shared.js';
import { PASS } from '../shapes/pipeline.shared.js';
import { type StepResult, ends, holds } from '../shapes/stepResult.shared.js';
import { withTask } from './stepText.js';

const combineOf = (value: string | undefined): Combine => COMBINE.find((one) => one === value) ?? 'all';

export function conditionStep(task: Task, stage: Stage): StepResult {
  const checks = checksOf(stage.settings?.checks);
  if (!checks.length) return holds(m().conditionEmpty(stage.name));
  const fill = (text: string) => withTask(text, task);
  const filled = checks.map((check) => ({ left: fill(check.left), operator: check.operator, right: fill(check.right) }));
  const yes = passes(checks, combineOf(stage.settings?.combine), fill);
  return ends(yes ? PASS : NO, { note: yes ? m().conditionYes(stage.name) : m().conditionNo(stage.name), output: { passed: yes, checks: filled } });
}

export function switchStep(task: Task, stage: Stage): StepResult {
  const cases = casesOf(stage.settings?.cases);
  if (!cases.length) return holds(m().switchEmpty(stage.name));
  const fill = (text: string) => withTask(text, task);
  const taken = cases.find((one) => one.checks.length > 0 && passes(one.checks, 'all', fill));
  return taken
    ? ends(taken.name, { note: m().switchTook(stage.name, taken.name), output: { branch: taken.name } })
    : ends(ELSE, { note: m().switchElse(stage.name), output: { branch: ELSE } });
}

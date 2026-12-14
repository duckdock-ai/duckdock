import { addEvent, getProject, getTask, rulesOn, type Rule, type Task } from '../db.js';
import { commandNamed, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { when } from '../platform/lifecycle.js';
import { readJson } from '../platform/stored.js';
import { checksOf, passes, type Check } from '../shapes/condition.shared.js';
import { z } from 'zod';
import { awaitsDecision, stepsAhead } from './dispatcher.js';
import { gateOf } from './gate.js';
import { stepType } from './steps.js';
import { withTask } from './stepText.js';

export const TRUST_STEPS = ['risk', 'block', 'auto_accept', 'auto_merge'] as const;
export type TrustStep = (typeof TRUST_STEPS)[number];
export const RULE_COMMANDS: readonly string[] = ['task.approve', 'task.message', 'evidence.assess_risk', 'evidence.record'];
const GATE_STATE = '{{gate.state}}';
const DELIVERS = '{{task.delivers}}';
const YES = 'yes';
const NO = 'no';

interface Template { checks: Check[]; command: string }
const sameGate: Check = { left: GATE_STATE, operator: 'equals', right: 'satisfied' };
const lowRisk: Check = { left: '{{evidence.risk.data.level}}', operator: 'equals', right: 'low' };
export const TRUST_TEMPLATES: Record<TrustStep, Template> = {
  risk: { checks: [], command: 'evidence.assess_risk' },
  block: { checks: [], command: '' },
  auto_accept: { checks: [sameGate, lowRisk, { left: DELIVERS, operator: 'equals', right: NO }], command: 'task.approve' },
  auto_merge: { checks: [sameGate, lowRisk, { left: '{{evidence.check.status}}', operator: 'equals', right: 'passed' }, { left: DELIVERS, operator: 'equals', right: YES }], command: 'task.approve' },
};
export const isTrustStep = (value: string): value is TrustStep => TRUST_STEPS.some((one) => one === value);
const orderOf = (rule: Rule): number => (isTrustStep(rule.template) ? TRUST_STEPS.indexOf(rule.template) : TRUST_STEPS.length);

function delivers(task: Task): boolean {
  const project = getProject(task.project_id);
  return !!project && stepsAhead(task, project).some((stage) => stepType(stage.kind)?.delivers === true);
}
export function ruleFill(task: Task): (text: string) => string {
  return (text) => withTask(text.replaceAll(GATE_STATE, gateOf(task).state).replaceAll(DELIVERS, delivers(task) ? YES : NO), task);
}
const holdsFor = (task: Task, checks: Check[], combine: string): boolean => passes(checks, combine === 'any' ? 'any' : 'all', ruleFill(task));

export function wouldPass(task: Task): TrustStep[] {
  const passing = (['auto_accept', 'auto_merge'] as const).filter((step) => holdsFor(task, TRUST_TEMPLATES[step].checks, 'all'));
  return gateOf(task).state === 'unsatisfied' ? ['block', ...passing] : passing;
}

const inputShape = z.record(z.string(), z.string());
export const ruleActor = (rule: Rule): Actor => ({ kind: 'rule', name: rule.name, ruleId: rule.id, projectId: rule.project_id, by: rule.turned_on_by });

async function applyRule(task: Task, rule: Rule): Promise<void> {
  const now = getTask(task.id);
  const named = commandNamed(rule.command);
  if (!now || !named || !awaitsDecision(now) || !holdsFor(now, checksOf(rule.checks), rule.combine)) return;
  const fill = ruleFill(now);
  const input = Object.fromEntries(Object.entries(readJson(rule.input, inputShape, {})).map(([key, value]) => [key, fill(value)]));
  try {
    await named.run(input, ruleActor(rule));
    addEvent(task.id, 'system', 'dock', m().ruleRan(rule.name, rule.turned_on_by));
  } catch (e) {
    addEvent(task.id, 'system', 'dock', m().ruleFailed(rule.name, e instanceof Error ? e.message : String(e)));
  }
}

export async function runRules(taskId: string): Promise<void> {
  const task = getTask(taskId);
  if (!task) return;
  for (const rule of [...rulesOn(task.project_id, 'waits_for_person')].sort((a, b) => orderOf(a) - orderOf(b))) await applyRule(task, rule);
}

when('waitsForPerson', ({ taskId }) => { void runRules(taskId).catch((e: unknown) => console.error('duckdock rules failed:', e instanceof Error ? e.message : String(e))); });

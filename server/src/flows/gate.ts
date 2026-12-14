import { rulesOf, type Task } from '../db.js';
import { checksOf, holds, type Check } from '../shapes/condition.shared.js';
import { personStage } from './dispatcher.js';
import { withTask } from './stepText.js';
import { GATE_BLOCKS } from '../projects/projectGate.js';

export const GATE_STATES = ['not_applicable', 'satisfied', 'unsatisfied', 'overridden'] as const;
export type GateState = (typeof GATE_STATES)[number];
export interface GateCheck extends Check { value: string; passed: boolean }
export interface Gate { state: GateState; blocks: boolean; checks: GateCheck[] }
export const NO_GATE: Gate = { state: 'not_applicable', blocks: false, checks: [] };

const RISK_NOT_HIGH: Check = { left: '{{evidence.risk.status}}', operator: 'equals', right: 'passed' };
const blockingOn = (projectId: string): boolean => rulesOf(projectId).some((rule) => rule.template === 'block' && rule.off === 0);

export function gateOf(task: Task): Gate {
  const stage = personStage(task);
  const settings = stage?.settings ?? {};
  const blocking = !!stage && blockingOn(task.project_id);
  const own = checksOf(settings.criteria);
  const checks = blocking && !own.some((check) => check.left === RISK_NOT_HIGH.left) ? [...own, RISK_NOT_HIGH] : own;
  if (!stage || !checks.length) return NO_GATE;
  const fill = (text: string) => withTask(text, task);
  const rows = checks.map((check) => { const value = fill(check.left); return { ...check, value, passed: holds(check.operator, value, fill(check.right)) }; });
  const met = settings.criteria_combine === 'any' ? rows.some((row) => row.passed) : rows.every((row) => row.passed);
  return { state: met ? 'satisfied' : 'unsatisfied', blocks: blocking || settings.criteria_block === GATE_BLOCKS, checks: rows };
}

export const unmetOf = (gate: Gate): GateCheck[] => gate.checks.filter((check) => !check.passed);


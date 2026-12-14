import { getRule, holdsOf, type DecisionHold, type Task } from '../db.js';
import { checksOf, holds, type Check } from '../shapes/condition.shared.js';
import { personStage } from './dispatcher.js';
import { lendValue, withTask } from './stepText.js';
import { GATE_BLOCKS } from '../projects/projectGate.js';
import { ruleHolds, storedEvent } from './ruleFill.js';

export const GATE_STATES = ['not_applicable', 'satisfied', 'unsatisfied', 'overridden'] as const;
export type GateState = (typeof GATE_STATES)[number];
export interface GateCheck extends Check { value: string; passed: boolean }
export interface GateHold { by: string; why: string; rule_id: string | null }
export interface Gate { state: GateState; blocks: boolean; checks: GateCheck[]; holds: GateHold[]; held: boolean }
export const NO_GATE: Gate = { state: 'not_applicable', blocks: false, checks: [], holds: [], held: false };

function criteriaOf(task: Task): Omit<Gate, 'holds' | 'held'> {
  const settings = personStage(task)?.settings ?? {};
  const checks = checksOf(settings.criteria);
  if (!checks.length) return { state: 'not_applicable', blocks: false, checks: [] };
  const fill = (text: string) => withTask(text, task);
  const rows = checks.map((check) => { const value = fill(check.left); return { ...check, value, passed: holds(check.operator, value, fill(check.right)) }; });
  const met = settings.criteria_combine === 'any' ? rows.some((row) => row.passed) : rows.every((row) => row.passed);
  return { state: met ? 'satisfied' : 'unsatisfied', blocks: settings.criteria_block === GATE_BLOCKS, checks: rows };
}

function stands(hold: DecisionHold, task: Task): boolean {
  if (!hold.rule_id) return true;
  const rule = getRule(hold.rule_id);
  return !!rule && rule.off === 0 && ruleHolds(rule, task, storedEvent(hold.event));
}

export function gateOf(task: Task): Gate {
  const stage = personStage(task);
  if (!stage) return NO_GATE;
  const standing = holdsOf(task.id, stage.id).filter((hold) => stands(hold, task)).map((hold) => ({ by: hold.by, why: hold.why, rule_id: hold.rule_id }));
  const criteria = criteriaOf(task);
  return { ...criteria, holds: standing, held: standing.length > 0 || (criteria.state === 'unsatisfied' && criteria.blocks) };
}

export const unmetOf = (gate: Gate): GateCheck[] => gate.checks.filter((check) => !check.passed);

lendValue('gate.state', (task) => criteriaOf(task).state);

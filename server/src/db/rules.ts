import { and, asc, eq, isNull } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { orm } from './connection.js';
import { newId } from './core.js';
import { decisionHolds, rules, ruleSets, type DecisionHold, type Rule, type RuleSet } from './schema/index.js';

export { type DecisionHold, type Rule, type RuleSet } from './schema/index.js';
const changed = () => announce({ type: 'state' });
const ordered = [asc(rules.position), asc(rules.created)];

export const rulesOf = (projectId: string): Rule[] => orm.select().from(rules).where(eq(rules.project_id, projectId)).orderBy(...ordered).all();
export const rulesOfSet = (setId: string): Rule[] => orm.select().from(rules).where(eq(rules.set_id, setId)).orderBy(...ordered).all();
export const rulesOn = (projectId: string, event: string): Rule[] => orm.select().from(rules).where(and(eq(rules.project_id, projectId), eq(rules.event, event), eq(rules.off, 0))).orderBy(...ordered).all();
export const getRule = (id: string): Rule | undefined => orm.select().from(rules).where(eq(rules.id, id)).get();
export function addRule(row: Omit<Rule, 'id' | 'created'>): Rule { const added = orm.insert(rules).values({ ...row, id: newId(), created: Date.now() }).returning().get(); changed(); return added; }
export function setRule(id: string, fields: Partial<Omit<Rule, 'id' | 'project_id' | 'set_id' | 'created'>>): Rule | undefined { const row = orm.update(rules).set(fields).where(eq(rules.id, id)).returning().get(); changed(); return row; }
export function removeRule(id: string): void { orm.delete(rules).where(eq(rules.id, id)).run(); changed(); }
export function removeRulesFromSet(projectId: string, setId: string): void { orm.delete(rules).where(and(eq(rules.project_id, projectId), eq(rules.from_set, setId))).run(); }

export const ruleSetList = (): RuleSet[] => orm.select().from(ruleSets).orderBy(asc(ruleSets.created)).all();
export const getRuleSet = (id: string): RuleSet | undefined => orm.select().from(ruleSets).where(eq(ruleSets.id, id)).get();
export const shippedSet = (key: string): RuleSet | undefined => orm.select().from(ruleSets).where(eq(ruleSets.shipped, key)).get();
export function addRuleSet(row: Omit<RuleSet, 'id' | 'created'>): RuleSet { const added = orm.insert(ruleSets).values({ ...row, id: newId(), created: Date.now() }).returning().get(); changed(); return added; }
export function setRuleSet(id: string, fields: Partial<Pick<RuleSet, 'name' | 'about'>>): RuleSet | undefined { const row = orm.update(ruleSets).set(fields).where(eq(ruleSets.id, id)).returning().get(); changed(); return row; }
export function removeRuleSet(id: string): void { orm.delete(ruleSets).where(eq(ruleSets.id, id)).run(); changed(); }
export function clearSetRules(setId: string): void { orm.delete(rules).where(eq(rules.set_id, setId)).run(); }

export const holdsOf = (taskId: string, stageId: string): DecisionHold[] => orm.select().from(decisionHolds).where(and(eq(decisionHolds.task_id, taskId), eq(decisionHolds.stage_id, stageId))).orderBy(asc(decisionHolds.ts)).all();
export function putHold(row: Omit<DecisionHold, 'id' | 'ts'>): DecisionHold {
  const same = and(eq(decisionHolds.task_id, row.task_id), eq(decisionHolds.stage_id, row.stage_id), row.rule_id ? eq(decisionHolds.rule_id, row.rule_id) : and(isNull(decisionHolds.rule_id), eq(decisionHolds.by, row.by)));
  orm.delete(decisionHolds).where(same).run();
  const added = orm.insert(decisionHolds).values({ ...row, id: newId(), ts: Date.now() }).returning().get();
  changed();
  return added;
}
export function releaseHolds(taskId: string): number {
  const gone = orm.delete(decisionHolds).where(eq(decisionHolds.task_id, taskId)).run().changes;
  if (gone) changed();
  return gone;
}

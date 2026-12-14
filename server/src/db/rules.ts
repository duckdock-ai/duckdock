import { and, asc, eq } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { orm } from './connection.js';
import { newId } from './core.js';
import { rules, type Rule, type RuleEvent } from './schema/index.js';

export { RULE_EVENTS, type Rule, type RuleEvent } from './schema/index.js';
const changed = () => announce({ type: 'state' });

export const rulesOf = (projectId: string): Rule[] => orm.select().from(rules).where(eq(rules.project_id, projectId)).orderBy(asc(rules.created)).all();
export const rulesOn = (projectId: string, event: RuleEvent): Rule[] => orm.select().from(rules).where(and(eq(rules.project_id, projectId), eq(rules.event, event), eq(rules.off, 0))).orderBy(asc(rules.created)).all();
export const getRule = (id: string): Rule | undefined => orm.select().from(rules).where(eq(rules.id, id)).get();
export function addRule(row: Omit<Rule, 'id' | 'created'>): Rule { const added = orm.insert(rules).values({ ...row, id: newId(), created: Date.now() }).returning().get(); changed(); return added; }
export function setRule(id: string, fields: Partial<Omit<Rule, 'id' | 'project_id' | 'created'>>): Rule | undefined { const row = orm.update(rules).set(fields).where(eq(rules.id, id)).returning().get(); changed(); return row; }
export function removeRule(id: string): void { orm.delete(rules).where(eq(rules.id, id)).run(); changed(); }

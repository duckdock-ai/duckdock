import { and, asc, desc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { newId } from './core.js';
import { orm } from './connection.js';
import { asks, permissionRules, type Ask, type AskStatus, type PermissionRule, type RuleScope } from './schema/index.js';

export type { Ask, AskChoice, AskStatus, Asker, PermissionRule, RuleEffect, RuleOrigin, RulePlace, RuleScope } from './schema/index.js';
export { ASK_CHOICES, ASKERS, RULE_EFFECTS, RULE_ORIGINS, RULE_PLACES, RULE_SCOPES } from './schema/index.js';

const LISTED_ANSWERS = 200;

export type AskFields = Omit<Ask, 'id' | 'status' | 'choice' | 'note' | 'answered_by' | 'answered_at' | 'rule_id' | 'asked_at'>;
export const createAsk = (fields: AskFields): Ask => orm.insert(asks).values({ ...fields, id: newId(), asked_at: Date.now() }).returning().get();
export const getAsk = (id: string): Ask | undefined => orm.select().from(asks).where(eq(asks.id, id)).get();
export function setAsk(id: string, fields: Partial<Omit<Ask, 'id'>>): void {
  if (Object.keys(fields).length) orm.update(asks).set(fields).where(eq(asks.id, id)).run();
}
export const openAsks = (): Ask[] => orm.select().from(asks).where(eq(asks.status, 'open')).orderBy(asks.asked_at).all();
export const answeredAsks = (): Ask[] => orm.select().from(asks).where(inArray(asks.status, ['answered', 'withdrawn'] satisfies AskStatus[])).orderBy(desc(asks.answered_at)).limit(LISTED_ANSWERS).all();
export const unaskedAsks = (): Ask[] => orm.select().from(asks).where(eq(asks.status, 'unasked')).orderBy(desc(asks.asked_at)).limit(LISTED_ANSWERS).all();
export const openAsksOfTask = (taskId: string): Ask[] => orm.select().from(asks).where(and(eq(asks.task_id, taskId), eq(asks.status, 'open'))).orderBy(asks.asked_at).all();
export const openAsksOfSession = (sessionId: string): Ask[] => orm.select().from(asks).where(and(eq(asks.session_id, sessionId), eq(asks.status, 'open'))).orderBy(asks.asked_at).all();
export const openAsksOfConversation = (conversationId: string): Ask[] => orm.select().from(asks).where(and(eq(asks.conversation_id, conversationId), eq(asks.status, 'open'))).orderBy(asks.asked_at).all();

export type PermissionRuleFields = Omit<PermissionRule, 'id' | 'at' | 'last_used' | 'revoked_at' | 'revoked_by'>;
export const createPermissionRule = (fields: PermissionRuleFields): PermissionRule => orm.insert(permissionRules).values({ ...fields, id: newId(), at: Date.now() }).returning().get();
export const getPermissionRule = (id: string): PermissionRule | undefined => orm.select().from(permissionRules).where(eq(permissionRules.id, id)).get();
interface RuleOwner { scope: RuleScope; id: string }
const IN_ORDER = [asc(permissionRules.at), asc(sql`rowid`)];
const ownedBy = (owners: RuleOwner[]) => or(...owners.map((one) => and(eq(permissionRules.scope, one.scope), eq(permissionRules.scope_id, one.id))));
const liveOf = (owners: RuleOwner[], narrower: SQL): PermissionRule[] =>
  owners.length ? orm.select().from(permissionRules).where(and(isNull(permissionRules.revoked_at), narrower, ownedBy(owners))).orderBy(...IN_ORDER).all() : [];
export const livePermissionRules = (): PermissionRule[] => orm.select().from(permissionRules).where(isNull(permissionRules.revoked_at)).orderBy(...IN_ORDER).all();
export const livePermissionRulesOf = (kind: string, owners: RuleOwner[]): PermissionRule[] => liveOf(owners, eq(permissionRules.kind, kind));
export const liveTemplateRulesOf = (owners: RuleOwner[]): PermissionRule[] => liveOf(owners, eq(permissionRules.origin, 'template'));
export function setPermissionRule(id: string, fields: Partial<Omit<PermissionRule, 'id'>>): void {
  if (Object.keys(fields).length) orm.update(permissionRules).set(fields).where(eq(permissionRules.id, id)).run();
}
export const revokePermissionRule = (id: string, by: string): void => setPermissionRule(id, { revoked_at: Date.now(), revoked_by: by });
export const permissionRuleUsed = (id: string): void => setPermissionRule(id, { last_used: Date.now() });
export const templateRulesOf = (scope: RuleScope, scopeId: string): PermissionRule[] => liveTemplateRulesOf([{ scope, id: scopeId }]);

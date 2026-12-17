import { and, asc, desc, eq } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { newId } from './core.js';
import { orm } from './connection.js';
import { leadGoals, type GoalStatus, type LeadGoal } from './schema/index.js';

export type { GoalStatus, LeadGoal } from './schema/index.js';
export { GOAL_STATUSES } from './schema/index.js';
const changed = () => announce({ type: 'state' });
const ACTIVE: GoalStatus = 'active';

export const getGoal = (id: string): LeadGoal | undefined => orm.select().from(leadGoals).where(eq(leadGoals.id, id)).get();
export const activeGoals = (): LeadGoal[] => orm.select().from(leadGoals).where(eq(leadGoals.status, ACTIVE)).orderBy(asc(leadGoals.started)).all();
export const goalsOfProject = (projectId: string, limit: number): LeadGoal[] => orm.select().from(leadGoals).where(eq(leadGoals.project_id, projectId)).orderBy(desc(leadGoals.started)).limit(limit).all();
export const activeGoalOf = (conversationId: string): LeadGoal | undefined => orm.select().from(leadGoals).where(and(eq(leadGoals.conversation_id, conversationId), eq(leadGoals.status, ACTIVE))).get();

type Given = Pick<LeadGoal, 'project_id' | 'conversation_id' | 'person_id' | 'text' | 'epic_id' | 'until' | 'budget'>;
export function addGoal(given: Given): LeadGoal {
  const saved = orm.insert(leadGoals).values({ ...given, id: newId(), status: ACTIVE, started: Date.now() }).returning().get();
  if (!saved) throw new Error('no goal saved');
  changed();
  return saved;
}

type Noted = Partial<Pick<LeadGoal, 'status' | 'ended' | 'ended_by' | 'woke'>>;
export function noteGoal(id: string, fields: Noted, tell = true): void {
  orm.update(leadGoals).set(fields).where(eq(leadGoals.id, id)).run();
  if (tell) changed();
}

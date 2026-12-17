import { activeGoalOf, projectSpentSince, type LeadGoal } from '../db.js';
import { dollarsOf } from '../agents/prices.js';
import { dollarsText } from '../shapes/budget.shared.js';
import { m } from '../platform/i18n.js';

export const goalSpent = (goal: Pick<LeadGoal, 'project_id' | 'started'>): number => dollarsOf(projectSpentSince(goal.project_id, goal.started));

export function goalLeft(goal: LeadGoal, spent: number | null): string {
  return m().goal.left(goal.until ? m().goal.at(goal.until) : '', spent === null ? '' : dollarsText(spent), goal.budget > 0 ? dollarsText(goal.budget) : '');
}

export function goalLine(conversationId: string): string {
  const goal = activeGoalOf(conversationId);
  return goal ? m().goal.line(goal.text, goalLeft(goal, null)) : '';
}

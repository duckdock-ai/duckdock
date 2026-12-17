import { activeGoalOf, epicTasks, projectSpentSince, type LeadGoal } from '../db.js';
import { dollarsOf } from '../agents/prices.js';
import { dollarsText } from '../shapes/budget.shared.js';
import { m } from '../platform/i18n.js';

const goalProjects = (goal: Pick<LeadGoal, 'project_id' | 'epic_id'>): string[] => [...new Set([goal.project_id, ...(goal.epic_id ? epicTasks(goal.epic_id).map((task) => task.project_id) : [])])];
export const goalSpent = (goal: Pick<LeadGoal, 'project_id' | 'epic_id' | 'started'>): number => goalProjects(goal).reduce((sum, projectId) => sum + dollarsOf(projectSpentSince(projectId, goal.started)), 0);

export function goalLeft(goal: LeadGoal, spent: number | null): string {
  return m().goal.left(goal.until ? m().goal.at(goal.until) : '', spent === null ? '' : dollarsText(spent), goal.budget > 0 ? dollarsText(goal.budget) : '');
}

export function goalLine(conversationId: string): string {
  const goal = activeGoalOf(conversationId);
  return goal ? m().goal.line(goal.text, goalLeft(goal, null)) : '';
}

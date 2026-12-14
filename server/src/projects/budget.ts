import { z } from 'zod';
import { getProject, getTask, projectSpend, projectSpentSince, spendByPerson, taskSpend, taskSpentWeighted, type Project, type Task } from '../db.js';
import { CommandError, define, mayManage } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { WEIGHTS_TEXT } from '../shapes/tokens.shared.js';

const WEEK_DAYS = 7;
const midnight = () => new Date().setHours(0, 0, 0, 0);
const weekAgo = () => { const day = new Date(midnight()); return day.setDate(day.getDate() - (WEEK_DAYS - 1)); };

export const dailyBudgetSpent = (project: Project): boolean => project.daily_budget_tokens > 0 && projectSpentSince(project.id, midnight()) >= project.daily_budget_tokens;
export function overBudget(project: Project, task: Pick<Task, 'id'>): string {
  if (project.task_budget_tokens > 0 && taskSpentWeighted(task.id) >= project.task_budget_tokens) return m().taskBudgetSpent(project.task_budget_tokens);
  return dailyBudgetSpent(project) ? m().projectBudgetSpent(project.name, project.daily_budget_tokens) : '';
}
export const leadOverBudget = (project: Project): string => (dailyBudgetSpent(project) ? m().leadBudgetSpent(project.name, project.daily_budget_tokens) : '');

export const spendOfProject = define({
  name: 'spend.project',
  effect: 'read',
  description: `What a project spent on agents today and over the last seven days, by kind of run: work, review, doubt (a doubter challenging a result), learning (the review of finished work for lessons), lead (the lead agent in the chat), memory (the review of a conversation). Spending is in tokens the model reported, split as providers bill them: tokens_in is all input, of which cache_read was read from the prompt cache and cache_write was written to it; tokens_out is output. Fresh input is tokens_in minus cache_read and cache_write. Also the limits of the project: task_budget_tokens and daily_budget_tokens, 0 for none; the limits count tokens weighted by price: ${WEIGHTS_TEXT}.`,
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }) => {
    const project = getProject(project_id);
    if (!project) throw new CommandError('not_found', m().projectMissing);
    return { today: projectSpend(project.id, midnight()), week: projectSpend(project.id, weekAgo()), task_budget_tokens: project.task_budget_tokens, daily_budget_tokens: project.daily_budget_tokens };
  },
});

export const spendOfPeople = define({
  name: 'spend.people',
  effect: 'read',
  description: 'What the work started by each person cost today and over the last seven days, across all projects: the tasks a person created and their turns with the lead agent; tokens are new input and output, cached the input read from the prompt cache. An empty person is work nobody signed: the operator of the machine or DuckDock itself. Only for those who manage DuckDock.',
  input: z.object({}),
  run: (_, actor) => {
    if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage);
    return { today: spendByPerson(midnight()), week: spendByPerson(weekAgo()) };
  },
});

export const spendOfTask = define({
  name: 'spend.task',
  effect: 'read',
  description: 'What a task spent, by kind of run: work, review, doubt, learning; tokens_in, cache_read, cache_write and tokens_out as in spend.project.',
  input: z.object({ task_id: z.string() }),
  run: ({ task_id }) => {
    if (!getTask(task_id)) throw new CommandError('not_found', m().taskNotFound);
    return { kinds: taskSpend(task_id) };
  },
});

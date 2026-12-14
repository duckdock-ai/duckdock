import { z } from 'zod';
import { runRecords } from './runRecords.js';
import { getProject, getTask, projectSpend, projectSpendByModel, projectSpentSince, spendByPerson, taskSpend, taskSpentWeighted, type Project, type Task } from '../db.js';
import { CommandError, define, mayManage } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { midnight, weekAgo } from '../platform/days.js';
import { WEIGHTS_TEXT } from '../agents/prices.js';


export const dailyBudgetSpent = (project: Project): boolean => project.daily_budget_tokens > 0 && projectSpentSince(project.id, midnight()) >= project.daily_budget_tokens;
export const weeklyBudgetSpent = (project: Project): boolean => project.weekly_budget_tokens > 0 && projectSpentSince(project.id, weekAgo()) >= project.weekly_budget_tokens;
function projectOverBudget(project: Project): string {
  if (dailyBudgetSpent(project)) return m().projectBudgetSpent(project.name, project.daily_budget_tokens);
  return weeklyBudgetSpent(project) ? m().projectWeekBudgetSpent(project.name, project.weekly_budget_tokens) : '';
}
export function overBudget(project: Project, task: Pick<Task, 'id'>): string {
  if (project.task_budget_tokens > 0 && taskSpentWeighted(task.id) >= project.task_budget_tokens) return m().taskBudgetSpent(project.task_budget_tokens);
  return projectOverBudget(project);
}
export function leadOverBudget(project: Project): string {
  if (dailyBudgetSpent(project)) return m().leadBudgetSpent(project.name, project.daily_budget_tokens);
  return weeklyBudgetSpent(project) ? m().leadWeekBudgetSpent(project.name, project.weekly_budget_tokens) : '';
}

export const spendOfProject = define({
  name: 'spend.project',
  effect: 'read',
  description: `What a project spent on agents today and over the last seven days, by kind of run: work, review, doubt (a doubter challenging a result), learning (the review of finished work for lessons), lead (the lead agent in the chat), memory (the review of a conversation). Spending is in tokens the model reported, split as providers bill them: tokens_in is all input, of which cache_read was read from the prompt cache and cache_write was written to it; tokens_out is output. Fresh input is tokens_in minus cache_read and cache_write; weighted is the spend weighed by price. models splits the same spend by the model each run used. Also the limits of the project: task_budget_tokens, daily_budget_tokens and weekly_budget_tokens, 0 for none; the limits count weighted tokens: ${WEIGHTS_TEXT}. A run stops at its next tool call once a limit is crossed and the task waits for a person.`,
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }) => {
    const project = getProject(project_id);
    if (!project) throw new CommandError('not_found', m().projectMissing);
    return {
      today: projectSpend(project.id, midnight()), week: projectSpend(project.id, weekAgo()),
      models: { today: projectSpendByModel(project.id, midnight()), week: projectSpendByModel(project.id, weekAgo()) },
      task_budget_tokens: project.task_budget_tokens, daily_budget_tokens: project.daily_budget_tokens, weekly_budget_tokens: project.weekly_budget_tokens,
    };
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
  description: 'What a task spent, by kind of run (work, review, doubt, learning) with tokens_in, cache_read, cache_write, tokens_out and weighted as in spend.project, and the record of every run: its model, its tokens by kind, each tool with its calls, failures and time in milliseconds, the calls that failed with the start of their output, each sub-agent the run started with its model, tokens, tool calls and time, and details: counters such as dropped thinking blocks.',
  input: z.object({ task_id: z.string() }),
  run: ({ task_id }) => {
    if (!getTask(task_id)) throw new CommandError('not_found', m().taskNotFound);
    return { kinds: taskSpend(task_id), runs: runRecords(task_id) };
  },
});

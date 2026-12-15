import { z } from 'zod';
import { runRecords } from './runRecords.js';
import { getAgent, getProject, getTask, projectSpend, projectSpendByModel, projectSpentSince, spendByPerson, taskSpend, taskSpentWeighted, type Project, type Task } from '../db.js';
import { CommandError, define, mayManage } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { midnight, weekAgo } from '../platform/days.js';
import { WEIGHTS_TEXT } from '../agents/prices.js';
import { scoreBy, scoreByProject, scoresWithin, taskScore } from './score.js';
import { sumOf } from '../shapes/score.shared.js';
import { DAY_MS } from '../platform/units.js';

const SCORE_DAYS = 30;
const SCORE_DAYS_MAX = 365;
const SCORE_TEXT = 'A score is how a task ended, counted from what DuckDock recorded, with no model call: first_time (accepted with no return), after_returns (accepted after returns by a person or a review step), returned (returned and not yet accepted), failed, or undone (its merge was taken back); with returns, overridden (accepted despite the criteria), landed (merged or a pull request delivered), checks_failed, holds, weighted tokens, hours from the request to the outcome, the agent, pipeline and model. A sum gives the counts, first_time_share in per cent, avg_returns, cost_per_accepted in weighted tokens (everything the tasks spent over the accepted ones) and median_hours.';

const missingTask = (): never => { throw new CommandError('not_found', m().taskNotFound); };
function weekScore(projectId: string) {
  const scores = scoresWithin({ since: weekAgo(), until: Date.now() + 1 }, { projectId });
  return { week: sumOf(scores), ...scoreBy(scores) };
}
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
  description: `What a project spent on agents today and over the last seven days, by kind of run: work, review, doubt (a doubter challenging a result), learning (the review of finished work for lessons), lead (the lead agent in the chat), memory (the review of a conversation). Spending is in tokens the model reported, split as providers bill them: tokens_in is all input, of which cache_read was read from the prompt cache and cache_write was written to it; tokens_out is output. Fresh input is tokens_in minus cache_read and cache_write; weighted is the spend weighed by price. models splits the same spend by the model each run used. Also the limits of the project: task_budget_tokens, daily_budget_tokens and weekly_budget_tokens, 0 for none; the limits count weighted tokens: ${WEIGHTS_TEXT}. A run stops at its next tool call once a limit is crossed and the task waits for a person. score sums how the tasks that ended over the last seven days ended, also by agent, pipeline and model; the fields are those of spend.agent.`,
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }) => {
    const project = getProject(project_id);
    if (!project) throw new CommandError('not_found', m().projectMissing);
    return {
      today: projectSpend(project.id, midnight()), week: projectSpend(project.id, weekAgo()),
      models: { today: projectSpendByModel(project.id, midnight()), week: projectSpendByModel(project.id, weekAgo()) },
      score: weekScore(project.id),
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
  description: `What a task spent, by kind of run (work, review, doubt, learning) with tokens_in, cache_read, cache_write, tokens_out and weighted as in spend.project, and the record of every run: its model, its tokens by kind, each tool with its calls, failures and time in milliseconds, the calls that failed with the start of their output, each sub-agent the run started with its model, tokens, tool calls and time, and details: counters such as dropped thinking blocks; and score, how the task ended with the fields of spend.agent, or null while it has not.`,
  input: z.object({ task_id: z.string() }),
  run: ({ task_id }) => {
    const score = taskScore(getTask(task_id) ?? missingTask());
    return { kinds: taskSpend(task_id), runs: runRecords(task_id), score };
  },
});

export const spendOfAgent = define({
  name: 'spend.agent',
  effect: 'read',
  description: `How the tasks of an agent ended over the last days (30 by default), in every project: the sum of their scores, and the same by project and by model. ${SCORE_TEXT}`,
  input: z.object({ agent_id: z.string(), days: z.coerce.number().int().min(1).max(SCORE_DAYS_MAX).default(SCORE_DAYS) }),
  run: ({ agent_id, days }) => {
    const agent = getAgent(agent_id);
    if (!agent) throw new CommandError('not_found', m().agentMissing);
    const now = Date.now();
    const scores = scoresWithin({ since: now - days * DAY_MS, until: now + 1 }, { agent: agent.name });
    return { days, score: sumOf(scores), by_project: scoreByProject(scores), by_model: scoreBy(scores).models };
  },
});

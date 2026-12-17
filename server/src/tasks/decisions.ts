import { z } from 'zod';
import { CommandError, run, type Actor } from '../platform/command.js';
import { addChat, getChatMessage, getProject, getTask, setChatText, type Task } from '../db.js';
import { stepsAhead } from '../flows/dispatcher.js';
import { stepType } from '../flows/steps.js';
import { m } from '../platform/i18n.js';
import { taskApprove, taskReject } from './reviewCommands.js';
import { taskArchive, taskMessage, taskUpdate } from './taskCommands.js';
import { parseJson } from '../platform/stored.js';
import { existsSync } from 'node:fs';
import { hasChanges } from '../platform/git.js';

type Delivery = 'none' | 'delivers';
interface DecisionAction { comment?: boolean; delivery?: Delivery; hint: string; run: (taskId: string, comment: string, actor: Actor) => unknown }
export const DECISION_ACTIONS: Record<string, DecisionAction> = {
  accept: { delivery: 'none', hint: 'accept the result; nothing is merged (the task has no changes, or its route delivers nothing)', run: (id, _, actor) => run(taskApprove, { id }, actor) },
  apply: { delivery: 'delivers', hint: 'apply the changes: accept, and the route merges them or opens a pull request as the project is set', run: (id, _, actor) => run(taskApprove, { id }, actor) },
  return: { comment: true, hint: 'send the task back to its agent with the comment as the remark', run: (id, comment, actor) => run(taskReject, { id, comment }, actor) },
  message: { comment: true, hint: 'write the comment to the task agent', run: (id, text, actor) => run(taskMessage, { id, text }, actor) },
  retry: { hint: 'queue the task to run again', run: (id, _, actor) => run(taskUpdate, { id, status: 'ready' }, actor) },
  archive: { hint: 'put the task in the archive', run: (id, _, actor) => run(taskArchive, { id, archived: true }, actor) },
  nothing: { hint: 'leave the task as it is', run: () => undefined },
};
const MAX_OPTIONS = 5;
const MAX_LABEL_CHARS = 60;
const MAX_SUMMARY_CHARS = 2000;
const MAX_COMMENT_CHARS = 4000;

const option = z.object({ label: z.string().trim().min(1).max(MAX_LABEL_CHARS), action: z.string(), comment: z.string().trim().max(MAX_COMMENT_CHARS).default('') });
export const proposal = z.object({ task_id: z.string(), summary: z.string().trim().min(1).max(MAX_SUMMARY_CHARS), options: z.array(option).min(1).max(MAX_OPTIONS) });
const standing = z.object({ status: z.string(), stage_id: z.string().nullable() });
const stored = proposal.extend({
  chosen: z.number().int().nullable().default(null), result: z.string().nullable().default(null),
  at: standing.nullable().default(null), outdated: z.boolean().default(false),
});
export type Decision = z.infer<typeof stored>;

async function deliveryOf(task: Task): Promise<Delivery> {
  const project = getProject(task.project_id);
  if (!project || !task.worktree || !existsSync(task.worktree) || !stepsAhead(task, project).some((s) => stepType(s.kind)?.delivers === true)) return 'none';
  return (await hasChanges(project, task.worktree)) ? 'delivers' : 'none';
}

export async function propose(projectId: string, conversationId: string, raw: unknown) {
  const given = proposal.parse(raw);
  const task = getTask(given.task_id);
  if (!task || task.project_id !== projectId) throw new CommandError('not_found', m().taskNotFound);
  const delivery = await deliveryOf(task);
  for (const o of given.options) {
    const action = DECISION_ACTIONS[o.action];
    if (!action) throw new CommandError('invalid', m().unknownDecision(o.action, Object.keys(DECISION_ACTIONS).join(', ')));
    if (action.comment && !o.comment) throw new CommandError('invalid', m().decisionNeedsComment(o.label));
    if (action.delivery && action.delivery !== delivery) throw new CommandError('invalid', delivery === 'delivers' ? m().decisionDelivers : m().decisionDeliversNothing);
  }
  return addChat(projectId, 'decision', JSON.stringify({ ...given, chosen: null, result: null, at: { status: task.status, stage_id: task.stage_id }, outdated: false } satisfies Decision), { conversationId });
}

const deciding = new Set<number>();

export async function decide(projectId: string, messageId: number, index: number, actor: Actor) {
  const message = getChatMessage(messageId);
  if (!message || message.project_id !== projectId || message.role !== 'decision') throw new CommandError('not_found', m().decisionMissing);
  const decision = parseJson(message.text, stored);
  if (decision.chosen !== null || deciding.has(messageId)) throw new CommandError('conflict', m().decisionTaken);
  if (decision.outdated) throw new CommandError('conflict', m().decisionOutdated);
  const task = getTask(decision.task_id);
  if (decision.at && (!task || task.status !== decision.at.status || task.stage_id !== decision.at.stage_id)) {
    setChatText(messageId, JSON.stringify({ ...decision, outdated: true } satisfies Decision));
    throw new CommandError('conflict', m().decisionOutdated);
  }
  const picked = decision.options[index];
  const action = picked && DECISION_ACTIONS[picked.action];
  if (!picked || !action) throw new CommandError('invalid', m().decisionMissing);
  deciding.add(messageId);
  try { await action.run(decision.task_id, picked.comment, actor); } finally { deciding.delete(messageId); }
  return setChatText(messageId, JSON.stringify({ ...decision, chosen: index, result: m().decisionDone(picked.label, actor.kind === 'operator' ? actor.person?.name : undefined) } satisfies Decision));
}

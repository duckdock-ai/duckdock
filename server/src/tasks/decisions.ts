import { z } from 'zod';
import { CommandError, run, type Actor } from '../platform/command.js';
import { addChat, getChatMessage, getTask, setChatText } from '../db.js';
import { m } from '../platform/i18n.js';
import { taskApprove, taskReject } from './reviewCommands.js';
import { taskArchive, taskMessage, taskUpdate } from './taskCommands.js';
import { parseJson } from '../platform/stored.js';

interface DecisionAction { comment?: boolean; run: (taskId: string, comment: string, actor: Actor) => unknown }
export const DECISION_ACTIONS: Record<string, DecisionAction> = {
  accept: { run: (id, _, actor) => run(taskApprove, { id }, actor) },
  return: { comment: true, run: (id, comment, actor) => run(taskReject, { id, comment }, actor) },
  message: { comment: true, run: (id, text, actor) => run(taskMessage, { id, text }, actor) },
  retry: { run: (id, _, actor) => run(taskUpdate, { id, status: 'ready' }, actor) },
  archive: { run: (id, _, actor) => run(taskArchive, { id, archived: true }, actor) },
  nothing: { run: () => undefined },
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

export function propose(projectId: string, raw: unknown) {
  const given = proposal.parse(raw);
  const task = getTask(given.task_id);
  if (!task || task.project_id !== projectId) throw new CommandError('not_found', m().taskNotFound);
  for (const o of given.options) {
    const action = DECISION_ACTIONS[o.action];
    if (!action) throw new CommandError('invalid', m().unknownDecision(o.action, Object.keys(DECISION_ACTIONS).join(', ')));
    if (action.comment && !o.comment) throw new CommandError('invalid', m().decisionNeedsComment(o.label));
  }
  return addChat(projectId, 'decision', JSON.stringify({ ...given, chosen: null, result: null, at: { status: task.status, stage_id: task.stage_id }, outdated: false } satisfies Decision));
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

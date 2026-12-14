import { z } from 'zod';
import { askModelSpent } from '../agents/ask.js';
import { roleRun } from '../settings/config.js';
import { connectionFor } from '../agents/connections.js';
import { NOTHING_SPENT, endRunRow, getProject, getTask, newId, RUN_KIND, runsSince, startRunRow, taskCriteria, type Project, type Task } from '../db.js';
import { CommandError, define } from '../platform/command.js';
import { taskDiff } from '../platform/git.js';
import { m } from '../platform/i18n.js';
import { EVIDENCE_KIND, EVIDENCE_SOURCE, OPEN_FIELD, recordEvidence } from './evidence.js';

export const DOUBT_ROUNDS = 3;
const CLAIM_CHARS = 4000;
const CHANGE_CHARS = 30_000;
const DOUBTER = 'Doubter';
const NOTHING = 'NOTHING';
const RUNTIME = 'claude-code';

const SYSTEM = `You are the doubter. Another agent did a piece of work and claims a result. You see the task, the change it made and its claim. You do not see its reasoning and you owe it no agreement.

Find what is wrong. Look for:
- a claim the change does not support: something said to be true that the code does not make true;
- a case the task implies and the change does not handle: empty input, a second call, an error half way, two things at once, a restart;
- a part of the task that was left out, or done differently from what was asked;
- something broken next to the change: a caller, a stored value, a rule stated in the task;
- a check that proves less than the claim says.

Rules:
- Judge the change, not the wording of the claim.
- Every remark names the place (file and line when the change shows it) and says what would go wrong, concretely. No advice about style, naming or taste.
- Do not invent a problem to have something to say. If you find nothing, answer with the single word ${NOTHING}.
- Answer with a numbered list of remarks, most serious first, at most seven. Nothing else.`;

const remarkCount = (answer: string): number => Math.max(1, answer.split('\n').filter((line) => /^\s*\d+[.)]\s/.test(line)).length);

function asked(task: Task, change: string, claim: string): string {
  const criteria = taskCriteria(task).map((c) => `- ${c.text}`).join('\n');
  const shown = change.length > CHANGE_CHARS ? `${change.slice(0, CHANGE_CHARS)}\n… (the change is cut here)` : change;
  return [
    `# The task\n${task.title}\n\n${task.description}`,
    criteria ? `# Must be true for the task to be accepted\n${criteria}` : '',
    `# The change\n${shown || '(no change to files)'}`,
    `# The claim\n${claim}`,
  ].filter(Boolean).join('\n\n');
}

async function doubted(project: Project, task: Task, claim: string): Promise<string> {
  const change = await taskDiff(project, task).catch(() => '');
  const id = newId();
  startRunRow({ id, kind: RUN_KIND.doubt, projectId: project.id, taskId: task.id, agent: DOUBTER, runtime: RUNTIME, model: roleRun('doubt').model, connectionId: connectionFor({ runtime: RUNTIME, connection_id: roleRun('doubt').connectionId })?.id ?? null });
  let spent = NOTHING_SPENT;
  let model = roleRun('doubt').model;
  let ok = false;
  try {
    const role = roleRun('doubt');
    const answer = await askModelSpent({ system: SYSTEM, prompt: asked(task, change, claim), model: role.model || undefined, connectionId: role.connectionId });
    spent = answer.spent;
    model = answer.model;
    ok = true;
    return answer.text;
  } finally { endRunRow(id, ok ? 'ok' : 'error', spent, model); }
}

export const doubtAsk = define({
  name: 'doubt.ask',
  lead: 'never',
  effect: 'write',
  description: `Have the result of a task challenged by a doubter: a separate agent with an empty context that sees the task, the change in the working copy and your claim, and answers with what is wrong. State in the claim what you changed, what you say is now true and how you checked it. Settle every remark: fix it, disprove it with evidence, or name it as open in your report. At most ${DOUBT_ROUNDS} rounds for one run of a step.`,
  input: z.object({ task_id: z.string(), claim: z.string().trim().min(1).max(CLAIM_CHARS) }),
  run: async ({ task_id, claim }) => {
    const task = getTask(task_id);
    const project = task && getProject(task.project_id);
    if (!task || !project) throw new CommandError('not_found', m().taskNotFound);
    const done = runsSince(task.id, RUN_KIND.doubt, task.run_started ?? 0);
    if (done >= DOUBT_ROUNDS) return { round: done, left: 0, remarks: [], next: m().doubtSpent(DOUBT_ROUNDS) };
    const answer = await doubted(project, task, claim);
    const left = DOUBT_ROUNDS - done - 1;
    const nothing = answer.trim() === NOTHING;
    const remarks = nothing ? 0 : remarkCount(answer);
    await recordEvidence({ task: getTask(task.id) ?? task, project, kind: EVIDENCE_KIND.goals, step: DOUBTER, source: EVIDENCE_SOURCE.doubter, status: nothing ? 'passed' : 'failed', data: { round: done + 1, remarks: nothing ? '' : answer.slice(0, CLAIM_CHARS), [OPEN_FIELD]: remarks } });
    if (nothing) return { round: done + 1, left, remarks: [], next: m().doubtNothing };
    return { round: done + 1, left, remarks: answer, next: m().doubtSettle(left) };
  },
});

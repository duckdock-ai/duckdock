import { queueChanged } from '../platform/lifecycle.js';
import { z } from 'zod';
import { stepEnds } from '../flows/flow.js';
import { CommandError, define, isPerson, type Actor } from '../platform/command.js';
import { addEvent, getProject, getTask, setTask } from '../db.js';
import { accept, decisionForm, stepsAhead } from '../flows/dispatcher.js';
import { checkedValues } from '../platform/fieldCheck.js';
import { m } from '../platform/i18n.js';
import { announce } from '../platform/bus.js';
import { mergedState, undoMerge, type Merged } from '../platform/git.js';
import { markOwn } from '../people/ownAction.js';
import { signed } from './taskCommands.js';
import { PASS } from '../shapes/pipeline.shared.js';

const CHANGES = 'changes';

function decided(id: string, actor: Actor) {
  if (!isPerson(actor)) throw new CommandError('forbidden', m().decisionIsPersons);
  const task = getTask(id);
  const project = task && getProject(task.project_id);
  if (!task || !project) throw new CommandError('not_found', m().taskNotFound);
  return { task, project };
}
function waiting(id: string, actor: Actor) {
  const { task, project } = decided(id, actor);
  if (task.status === 'running') throw new CommandError('conflict', m().agentStillRunning);
  markOwn(task.id, actor);
  return { task, project };
}

export const taskApprove = define({
  name: 'task.approve',
  lead: 'ask',
  effect: 'write',
  description: 'Accept a task that waits for a decision. What happens next is what its pipeline has after the person: a merge, a pull request, or nothing, and then the branch is kept.',
  input: z.object({ id: z.string(), values: z.record(z.string(), z.unknown()).optional().describe('Answers to the form of the person step the task waits at, when it has one: field id to value.') }),
  run: (input, actor): { ok: true } => {
    const { task, project } = waiting(input.id, actor);
    const form = decisionForm(task);
    const values = form ? checkedValues(form, input.values ?? {}) : undefined;
    const ahead = stepsAhead(task, project).map((s) => s.name);
    addEvent(task.id, 'review', signed(actor), ahead.length ? m().approvedThen(ahead.join(' → ')) : task.branch ? m().approvedKept(task.branch) : m().approved, { detail: JSON.stringify({ verdict: PASS }) });
    accept(task, values);
    return { ok: true };
  },
});

export const taskMerged = define({
  name: 'task.merged',
  effect: 'read',
  description: 'Whether the changes of a task were merged into the base branch and whether that merge was undone since.',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor): Promise<Merged> => { const { task, project } = decided(id, actor); return mergedState(project, task); },
});

export const taskUndo = define({
  name: 'task.undo',
  lead: 'ask',
  effect: 'destructive',
  description: 'Undo the changes an accepted task merged into the base branch: one new commit that takes them back out, the history stays. Later changes of other tasks are kept; when they touch the same lines the undo is refused and nothing changes.',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor): Promise<{ ok: true }> => {
    const { task, project } = decided(id, actor);
    const state = await mergedState(project, task);
    if (!state.merged) throw new CommandError('invalid', m().undoNothing);
    if (state.undone) throw new CommandError('conflict', m().undoAlready);
    try { await undoMerge(project, task); } catch (e) { throw new CommandError('conflict', e instanceof Error ? e.message : String(e)); }
    addEvent(task.id, 'system', signed(actor), m().undone(project.base_branch));
    announce({ type: 'state' });
    return { ok: true };
  },
});

export const taskReject = define({
  name: 'task.reject',
  lead: 'ask',
  effect: 'write',
  description: 'Return a task that waits for a decision to its author, with a comment saying what to change.',
  input: z.object({ id: z.string(), comment: z.string().trim() }),
  run: (input, actor): { ok: true } => {
    if (!input.comment) throw new CommandError('invalid', m().reworkCommentRequired);
    const { task } = waiting(input.id, actor);
    addEvent(task.id, 'review', signed(actor), m().returnedForRework(input.comment), { detail: JSON.stringify({ correction: input.comment, verdict: CHANGES }) });
    stepEnds(task.id, { status: 'done', outcome: 'changes', note: input.comment });
    setTask(task.id, { status: 'ready', pending_input: m().operatorRework(input.comment) });
    queueChanged();
    return { ok: true };
  },
});

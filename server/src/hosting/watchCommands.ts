import { z } from 'zod';
import { addEvent, changeWatch, getPull, getTask, liveWatchOf, noteReport, noteReviewKind, reviewKindSamples, setTask, watchPending, watchProblems, type PullWatchRow, type Task } from '../db.js';
import { CommandError, define, isPerson, type Actor } from '../platform/command.js';
import { git } from '../platform/gitRun.js';
import { m } from '../platform/i18n.js';
import { announce, queueChanged } from '../platform/lifecycle.js';
import { ANSWER_OUTCOMES } from '../shapes/pullWatch.shared.js';
import { reach } from '../tasks/reach.js';
import { signed } from '../tasks/taskCommands.js';
import { takePull } from './take.js';
import { wakeWatch, watchedPull, watchLimitsOf } from './watch.js';
import { reasonNames } from './watchLimits.js';
import { addRunToolSource } from '../flows/extensionPoints.js';
import { commandTool, ownTask } from '../flows/runtools.js';
import type { McpTool } from '../flows/bridge.js';
import type { ToolContext } from '../knowledge/memory.js';

const REPLY_CHARS = 4000;
const KIND_CHARS = 60;
const SAMPLE_CHARS = 300;
const SAMPLES_SHOWN = 3;
const KIND_SHAPE = /^[a-z0-9][a-z0-9-]*$/;

function watching(taskId: string, actor: Actor): { task: Task; watch: PullWatchRow } {
  const task = actor.kind === 'agent' ? getTask(taskId) : reach(taskId, actor);
  if (!task || (actor.kind === 'agent' && actor.taskId !== task.id)) throw new CommandError('not_found', m().taskNotFound);
  const watch = liveWatchOf(task.id);
  if (!watch) throw new CommandError('conflict', m().watchNotWatching);
  return { task, watch };
}
function personOnly(actor: Actor): void {
  if (!isPerson(actor)) throw new CommandError('forbidden', m().watchPersonOnly);
}

export const pullWatch = define({
  name: 'pull.watch',
  effect: 'write',
  description: 'Make a task that watches a pull request without a task: while it is open, DuckDock reacts to failed checks, new review comments from people who can write to the repository and conflicts with the base, and a coding agent fixes them on its branch. It never merges, approves or force-pushes. It ends when the pull request is merged or closed, after the time limit, or when you stop it.',
  input: z.object({ project_id: z.string(), id: z.string().describe('The id of the pull request from pull.list') }),
  run: (input, actor) => takePull(input, 'watch', actor),
});

export const pullWatchStop = define({
  name: 'pull.watch_stop',
  rules: 'free',
  effect: 'write',
  description: 'Stop watching the pull request of a task. The task goes on past the watch step.',
  input: z.object({ task_id: z.string() }),
  run: ({ task_id }, actor) => {
    const { task } = watching(task_id, actor);
    changeWatch(task.id, { stop: 1 });
    addEvent(task.id, 'system', signed(actor), m().watchStopAsked);
    wakeWatch(task.id);
    return { ok: true };
  },
});

export const pullWatchAllow = define({
  name: 'pull.watch_allow',
  lead: 'never',
  effect: 'write',
  description: 'Give your word for one push of a watched task that changes files the watch keeps for people: the current commit may be pushed, and the task goes on.',
  input: z.object({ task_id: z.string() }),
  run: async ({ task_id }, actor) => {
    personOnly(actor);
    const { task, watch } = watching(task_id, actor);
    if (!task.worktree) throw new CommandError('conflict', m().noWorktree);
    const head = (await git(task.worktree, 'rev-parse', 'HEAD')).trim();
    changeWatch(task.id, { allow_sha: head, problems: watchProblems(watch).filter((one) => one.kind !== 'files') });
    addEvent(task.id, 'system', signed(actor), m().watchAllowed(head.slice(0, SHORT_SHA)));
    if (task.status === 'review') { noteReport(task.id, { held: null }); setTask(task.id, { status: 'ready', activity: '' }); queueChanged(); }
    return { ok: true };
  },
});
const SHORT_SHA = 7;

export const pullWatchGiveBack = define({
  name: 'pull.watch_give_back',
  lead: 'never',
  effect: 'write',
  description: 'Give the problems the watch handed you back to it once you have dealt with them: it counts their pushes from zero and reacts to them again.',
  input: z.object({ task_id: z.string() }),
  run: ({ task_id }, actor) => {
    personOnly(actor);
    const { task, watch } = watching(task_id, actor);
    changeWatch(task.id, { problems: watchProblems(watch).filter((one) => !one.handed) });
    addEvent(task.id, 'system', signed(actor), m().watchGivenBack);
    wakeWatch(task.id);
    return { ok: true };
  },
});

const answerInput = z.object({
  task_id: z.string(),
  thread_id: z.string().describe('The id of the review thread, as the watch gave it'),
  reply: z.string().trim().min(1).max(REPLY_CHARS).describe('What to answer in the thread: what you changed, or why you did not'),
  outcome: z.enum(ANSWER_OUTCOMES).describe('fixed: you changed the code for it, the thread is resolved after your change is pushed. answered: an answer without a change, the thread stays open. person: it needs the person, give the reason'),
  reason: z.string().default('').describe('With outcome person: one of the reasons the watch named'),
  kind: z.string().trim().max(KIND_CHARS).default('').describe('A short lower-case slug for the kind of remark, the same words for the same kind across pull requests, e.g. missing-test, naming, error-handling'),
});

function noteKind(task: Task, pullId: string, kind: string, sample: string): void {
  if (!KIND_SHAPE.test(kind)) return;
  const count = noteReviewKind({ project_id: task.project_id, kind, pull_id: pullId, sample: sample.slice(0, SAMPLE_CHARS) });
  if (count !== watchLimitsOf(task).repeats) return;
  addEvent(task.id, 'system', 'dock', m().watchKindRepeated(kind, count));
  announce('reviewRepeated', { taskId: task.id, kind, pulls: count, samples: reviewKindSamples(task.project_id, kind).slice(0, SAMPLES_SHOWN).join('\n---\n') });
}

export const pullWatchAnswer = define({
  name: 'pull.watch_answer',
  lead: 'never',
  effect: 'write',
  description: 'Answer a review thread the watch gave you. The answer is posted after your work is pushed; a fixed thread is then resolved. Use outcome person when the remark needs the person, with one of the reasons the watch named.',
  input: answerInput,
  run: async ({ task_id, thread_id, reply, outcome, reason, kind }, actor) => {
    const { task, watch } = watching(task_id, actor);
    const pull = watchedPull(task) ?? (watch.pull_id ? getPull(watch.pull_id) : undefined);
    if (!pull) throw new CommandError('conflict', m().watchNotWatching);
    if (kind) noteKind(task, pull.id, kind, reply);
    if (outcome === 'person') {
      const reasons = reasonNames(watchLimitsOf(task));
      if (!reasons.includes(reason)) return { ok: false, refused: m().watchReasonUnknown(reasons.join(', ')) };
      const problems = watchProblems(watch).map((one) => (one.key === `thread:${thread_id}` ? { ...one, handed: reason, fixing: false } : one));
      changeWatch(task.id, { problems });
      addEvent(task.id, 'system', 'dock', m().watchHanded(thread_id, reason));
      return { ok: true };
    }
    const head = task.worktree ? (await git(task.worktree, 'rev-parse', 'HEAD').catch(() => '')).trim() : '';
    const pending = watchPending(watch).filter((one) => one.thread !== thread_id);
    changeWatch(task.id, { pending: [...pending, { thread: thread_id, reply, outcome, kind, from_sha: head || pull.head_sha }] });
    return { ok: true };
  },
});

const answerTool = commandTool('answer_review_thread', pullWatchAnswer, { fixed: ownTask });
addRunToolSource((ctx): McpTool<ToolContext>[] => (ctx.role === 'work' && ctx.taskId && liveWatchOf(ctx.taskId) ? [answerTool] : []));

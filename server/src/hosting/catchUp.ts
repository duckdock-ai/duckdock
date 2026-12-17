import { z } from 'zod';
import { addEvent, getProject, getPull, listTasks, movedBy, pullsIn, pullsOfTask, setTask, type PullRequestRow, type Task } from '../db.js';
import { endRun } from '../flows/agentRun.js';
import { CommandError, define, type Actor } from '../platform/command.js';
import { commitPending } from '../platform/git.js';
import { git } from '../platform/gitRun.js';
import { m } from '../platform/i18n.js';
import { queueChanged } from '../platform/lifecycle.js';
import { viewerOf } from '../services/connectionOwner.js';
import { isLive } from '../shapes/pulls.shared.js';
import { reach } from '../tasks/reach.js';
import { logDecision } from '../tasks/decisionLog.js';
import { moveOf } from '../tasks/taskCommands.js';
import { closeIssue, closePull, commentOn, linkedIssues } from './githubClose.js';
import { actingConnection, asHostConnection, reposOf } from './repos.js';
import { watchLimitsOf } from './watch.js';
import { baseHead, fetchBase, UP_TO_BASE, upToBase } from './watchRead.js';

export const MAX_CATCH_UP_CHARS = 900;
export const MAX_DROP_REASON_CHARS = 240;
const OTHERS_SHOWN = 30;
const SHORT_SHA = 7;
const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

interface BaseFacts { ref: string; behind: number; ahead: number; head: string }
async function baseFacts(task: Task, pull: PullRequestRow): Promise<BaseFacts | string> {
  if (!task.worktree) return m().noWorktree;
  try {
    await fetchBase(task, pull);
    const [behind = '0', ahead = '0'] = (await git(task.worktree, 'rev-list', '--left-right', '--count', `${await baseHead(task)}...HEAD`)).trim().split(/\s+/);
    return { ref: pull.base_ref, behind: Number(behind), ahead: Number(ahead), head: (await baseHead(task)).slice(0, SHORT_SHA) };
  } catch (e) { return said(e); }
}

const pullFacts = (pull: PullRequestRow) => ({ id: pull.id, number: pull.number, repo: pull.repo, title: pull.title, url: pull.url, state: pull.state, checks: pull.checks, mergeable: pull.mergeable, base_ref: pull.base_ref, author: pull.author, head_ref: pull.head_ref });

async function otherPulls(task: Task): Promise<ReturnType<typeof pullFacts>[]> {
  const project = getProject(task.project_id);
  const repos = project ? await reposOf(project) : [];
  return pullsIn(repos).filter((pull) => isLive(pull) && pull.task_id !== task.id).slice(0, OTHERS_SHOWN).map(pullFacts);
}

export const taskCatchUp = define({
  name: 'task.catch_up',
  effect: 'read',
  description: 'The facts for catching up on a task, gathered in one call: the task (status, branch, whether it has a working copy), its pull requests with state and checks, how far its branch is behind and ahead of the fresh base of its open pull request (the base is fetched now), the other open tasks of the project and the open pull requests of the project that belong to no task or to another one (a teammate may already solve the same thing), and the summary kept from the last catch-up. Nothing changes. Follow the skill catch-up to decide whether to drop or continue the task.',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor) => {
    const task = reach(id, actor);
    const pulls = pullsOfTask(task.id);
    const open = pulls.find(isLive);
    const base = open ? await baseFacts(task, open) : null;
    return {
      task: { id: task.id, title: task.title, status: task.status, archived: task.archived !== null, branch: task.branch, has_worktree: !!task.worktree, updated: task.updated },
      pulls: pulls.map(pullFacts),
      base: typeof base === 'string' ? null : base,
      base_problem: typeof base === 'string' ? base : '',
      other_tasks: listTasks().filter((one) => one.project_id === task.project_id && one.id !== task.id && one.archived === null && one.status !== 'done' && one.kind !== 'epic').slice(-OTHERS_SHOWN).map((one) => ({ id: one.id, title: one.title, status: one.status })),
      other_pulls: await otherPulls(task),
      summary: task.catch_up,
    };
  },
});

async function closeOnHost(task: Task, pull: PullRequestRow, reason: string): Promise<string[]> {
  const acting = actingConnection(pull.host, pull.site, task);
  if (!acting) return [m().dropNoConnection(pull.repo, pull.number)];
  const c = asHostConnection(acting);
  const body = m().dropComment(reason);
  const problems: string[] = [];
  if (!(await commentOn(c, pull.repo, pull.number, body)) || !(await closePull(c, pull.repo, pull.number))) problems.push(m().dropNotClosed(pull.repo, pull.number));
  for (const issue of await linkedIssues(c, pull.repo, pull.number)) {
    if (!(await commentOn(c, issue.repo, issue.number, body)) || !(await closeIssue(c, issue.repo, issue.number))) problems.push(m().dropNotClosed(issue.repo, issue.number));
  }
  return problems;
}

export const taskDrop = define({
  name: 'task.drop',
  effect: 'write',
  description: 'Drop a task whose work is no longer needed: everything the task owns is closed through the one stop (its run, watch, processes, place and the tasks it called), its open pull requests are closed on the host with the reason as a comment, and so are the issues they would have closed; then the task is done and archived, with the reason in its feed. reason is one line a teammate reading the pull request understands. close_pulls: false keeps the pull requests open. Answers what could not be closed.',
  input: z.object({ id: z.string(), reason: z.string().trim().min(1).max(MAX_DROP_REASON_CHARS), close_pulls: z.boolean().default(true) }),
  touches: ({ id }) => [{ kind: 'task', id, act: 'changes' }],
  run: async ({ id, reason, close_pulls }, actor: Actor) => {
    const task = reach(id, actor);
    if (task.archived !== null) throw new CommandError('conflict', m().dropAlready);
    endRun(task.id, 'stopped', true);
    const problems: string[] = [];
    if (close_pulls) for (const pull of pullsOfTask(task.id).filter(isLive)) problems.push(...(await closeOnHost(task, pull, reason)));
    movedBy(task.id, moveOf(actor, reason), () => setTask(task.id, { status: 'done', activity: '', archived: Date.now() }));
    logDecision({ task, kind: 'dropped', actor, why: reason });
    addEvent(task.id, 'system', 'dock', m().dropped(reason));
    queueChanged();
    return { dropped: true, problems };
  },
});

export const pullComment = define({
  name: 'pull.comment',
  effect: 'write',
  description: 'Write a comment on a pull request on its host, for example to tell a teammate that their pull request already solves what a dropped task was for. id is the id from pull.list or task.catch_up. The comment is signed by the connection that would act for you.',
  input: z.object({ id: z.string(), text: z.string().trim().min(1).max(MAX_CATCH_UP_CHARS) }),
  run: async ({ id, text }, actor) => {
    const pull = getPull(id);
    if (!pull) throw new CommandError('not_found', m().pullNotFound);
    const acting = actingConnection(pull.host, pull.site, { author: viewerOf(actor) });
    if (!acting) throw new CommandError('conflict', m().dropNoConnection(pull.repo, pull.number));
    if (!(await commentOn(asHostConnection(acting), pull.repo, pull.number, text))) throw new CommandError('conflict', m().commentNotPosted(pull.repo, pull.number));
    return { ok: true };
  },
});

export const pullRefresh = define({
  name: 'pull.refresh',
  effect: 'write',
  description: 'Bring the branch of a task up to the fresh base of its open pull request: the base is fetched and merged into the branch in the task\'s working copy, and the result is pushed to the pull request. Answers merged, conflict (with the files, for the task agent to fix), protected (files a watch may not change) or refused (with the reason).',
  input: z.object({ task_id: z.string() }),
  touches: ({ task_id }) => [{ kind: 'task', id: task_id, act: 'changes' }],
  run: async ({ task_id }, actor) => {
    const task = reach(task_id, actor);
    const pull = pullsOfTask(task.id).find(isLive);
    if (!pull) throw new CommandError('conflict', m().refreshNoPull);
    if (!task.worktree) throw new CommandError('conflict', m().noWorktree);
    await commitPending(task);
    const up = await upToBase(task, pull, watchLimitsOf(task));
    if (up.kind === UP_TO_BASE.merged) addEvent(task.id, 'system', 'dock', m().refreshMerged(pull.base_ref, (await git(task.worktree, 'rev-parse', 'HEAD')).trim().slice(0, SHORT_SHA)));
    return up;
  },
});

export const taskCatchUpNote = define({
  name: 'task.catch_up_note',
  effect: 'write',
  description: 'Put the catch-up summary at the top of a task\'s Overview: four short lines, what this is, where it is now (name pull requests as #123 so they show as live chips), what is left, and one next step; end with the line saying nothing needs the person right now when that is true. It replaces the summary written before. Markdown.',
  input: z.object({ id: z.string(), text: z.string().trim().min(1).max(MAX_CATCH_UP_CHARS) }),
  touches: ({ id }) => [{ kind: 'task', id, act: 'writes' }],
  run: ({ id, text }, actor) => {
    const task = reach(id, actor);
    return setTask(task.id, { catch_up: text, catch_up_at: Date.now() }, false) ?? task;
  },
});

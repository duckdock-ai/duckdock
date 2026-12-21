import { existsSync } from 'node:fs';
import { commitPending, filesOf, forgetStepStart, git, MergeConflict, worktreeTurn, type GitProject, type GitTask } from './git.js';
import { m } from './i18n.js';
import type { Cleanup, Delivered, MergedFile, MergeMethod } from './merge.shared.js';

export const TASK_TRAILER = 'DuckDock-Task';
export async function tasksLandedOn(worktree: string, target: string, files: string[]): Promise<string[]> {
  if (!files.length) return [];
  const fork = (await git(worktree, 'merge-base', target, 'HEAD')).trim();
  const said = await git(worktree, 'log', '--first-parent', `--format=%(trailers:key=${TASK_TRAILER},valueonly)`, `${fork}..${target}`, '--', ...files);
  return [...new Set(said.split('\n').map((line) => line.trim()).filter(Boolean))];
}
const TASK_BRANCH_PREFIX = 'duckdock/';

export interface MergePlan { into: string; method: MergeMethod; title: string; body: string; cleanup: boolean }
export class LocalChangesInTheWay extends Error {}

const rev = async (repo: string, ref: string) => (await git(repo, 'rev-parse', '--verify', `${ref}^{commit}`)).trim();
const isAncestor = (repo: string, older: string, newer: string) => git(repo, 'merge-base', '--is-ancestor', older, newer).then(() => true, () => false);
const messageOf = (plan: MergePlan, task: GitTask) => [plan.title, plan.body, `${TASK_TRAILER}: ${task.id}`].filter((part) => part.trim()).join('\n\n');

async function mergedTree(repo: string, into: string, head: string): Promise<string> {
  try {
    return (await git(repo, 'merge-tree', '--write-tree', '--no-messages', into, head)).split('\n')[0]?.trim() ?? '';
  } catch { throw new MergeConflict(m().mergeConflict(into)); }
}

async function newTip(project: GitProject, task: GitTask, plan: MergePlan, before: string, head: string): Promise<string> {
  const repo = project.repo_path;
  if (plan.method === 'ff') {
    if (!(await isAncestor(repo, before, head))) throw new MergeConflict(m().notFastForward(plan.into));
    return head;
  }
  if (plan.method === 'rebase') {
    const worktree = await commitPending(task);
    try { await git(worktree, 'rebase', plan.into); } catch {
      await git(worktree, 'rebase', '--abort').catch(() => {});
      throw new MergeConflict(m().mergeConflict(plan.into));
    }
    return rev(worktree, 'HEAD');
  }
  const tree = await mergedTree(repo, before, head);
  const parents = plan.method === 'merge' ? ['-p', before, '-p', head] : ['-p', before];
  return (await git(repo, 'commit-tree', tree, ...parents, '-m', messageOf(plan, task))).trim();
}

async function moveTarget(project: GitProject, into: string, before: string, after: string): Promise<void> {
  const repo = project.repo_path;
  const current = (await git(repo, 'symbolic-ref', '--quiet', '--short', 'HEAD').catch(() => '')).trim();
  if (current !== into) { await git(repo, 'update-ref', `refs/heads/${into}`, after, before); return; }
  try { await git(repo, 'merge', '--ff-only', '--quiet', after); } catch (e) {
    throw new LocalChangesInTheWay(m().localChangesInTheWay(into, e instanceof Error ? e.message : String(e)));
  }
}

const changedFiles = async (repo: string, before: string, after: string): Promise<MergedFile[]> => filesOf(await git(repo, 'diff', '--numstat', before, after));

async function cleanUp(project: GitProject, task: GitTask): Promise<Cleanup> {
  const { worktree, branch } = task;
  if (!worktree || !existsSync(worktree)) return 'removed';
  try { await worktreeTurn(project, () => git(project.repo_path, 'worktree', 'remove', worktree)); } catch { return 'kept-dirty'; }
  if (branch?.startsWith(TASK_BRANCH_PREFIX)) await git(project.repo_path, 'branch', '-D', branch).catch(() => {});
  await forgetStepStart(project.repo_path, task.id);
  return 'removed';
}

export async function mergeInto(project: GitProject, task: GitTask, plan: MergePlan): Promise<Delivered> {
  if (!task.branch) throw new Error(m().noWorktree);
  await commitPending(task);
  const before = await rev(project.repo_path, plan.into);
  const head = await rev(project.repo_path, task.branch);
  const after = (await isAncestor(project.repo_path, head, before)) ? before : await newTip(project, task, plan, before, head);
  if (after !== before) await moveTarget(project, plan.into, before, after);
  const files = await changedFiles(project.repo_path, before, after);
  const cleanup = plan.cleanup ? await cleanUp(project, task) : 'kept';
  return { into: plan.into, method: plan.method, branch: task.branch, before, after, files, cleanup, at: Date.now() };
}

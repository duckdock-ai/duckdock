import { deliveredOf } from './merge.shared.js';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { keepFolder } from './folderHistory.js';
import { asDuckDock, git, gitPlacing, gitWith, inTurn, TRIALS_HOME, WORKTREES_HOME } from './gitRun.js';
import { forgetStepStart } from './stepStart.js';
import { m } from './i18n.js';
import { DAY_MS, SECOND_MS } from './units.js';
import { cache } from './cache.js';
import { gitEnv } from './shadow.js';

const MERGE_TREE_OUTPUT_BYTES = 8_388_608;
const BRANCH_SLUG_CHARS = 30;

export { git };
export interface GitProject { id: string; repo_path: string; base_branch: string }
export interface GitTask { id: string; title: string; branch: string | null; worktree: string | null; delivered: string }
export { forgetStepStart, markStepStart, stepRef } from './stepStart.js';

const FILES_TTL_MS = 30_000;
const MAX_TRACKED_PROJECTS = 100;
const tracked = cache<string[]>({ name: 'git.tracked-files', ttlMs: FILES_TTL_MS, maxEntries: MAX_TRACKED_PROJECTS, dropOn: (drop) => ({ state: (event) => { if (event.area === 'projects') drop(); } }) });
export const trackedFiles = (project: Pick<GitProject, 'id' | 'repo_path'>): Promise<string[]> => tracked.load(project.id, async () => (await git(project.repo_path, 'ls-files')).split('\n').filter(Boolean));

export async function inspectRepo(path: string): Promise<string> {
  if (!existsSync(path)) throw new Error(m().folderNotFound(path));
  await git(path, 'rev-parse', '--verify', 'HEAD').catch(() => { throw new Error(m().notARepo); });
  return (await git(path, 'rev-parse', '--abbrev-ref', 'HEAD')).trim();
}

export const TASK_BRANCHES = 'duckdock/';
const TASK_BRANCH_LEAF = 'work';
export function hasBranchNow(repoPath: string, branch: string): boolean {
  if (branch.startsWith(TASK_BRANCHES)) return false;
  const ran = Bun.spawnSync(['git', 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: repoPath, env: { ...gitEnv(repoPath), GIT_TERMINAL_PROMPT: '0' } });
  return ran.exitCode === 0;
}

export async function branchesOf(repoPath: string): Promise<string[]> {
  const listed = await git(repoPath, 'for-each-ref', '--format=%(refname:short)', 'refs/heads');
  return listed.split('\n').map((name) => name.trim()).filter((name) => name && !name.startsWith(TASK_BRANCHES));
}

const WORKTREE_LIST = join('.git', 'worktrees');
export const worktreeTurn = <T>(project: Pick<GitProject, 'repo_path'>, work: () => Promise<T>): Promise<T> => inTurn(join(project.repo_path, WORKTREE_LIST), work);

export async function ensureWorktree(project: GitProject, task: GitTask): Promise<{ worktree: string; branch: string; made: boolean }> {
  if (task.worktree && task.branch && existsSync(task.worktree)) return { worktree: task.worktree, branch: task.branch, made: false };
  const slug = task.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, BRANCH_SLUG_CHARS);
  const branch = task.branch ?? `${TASK_BRANCHES}${task.id}/${slug || TASK_BRANCH_LEAF}`;
  const dir = join(WORKTREES_HOME, project.id);
  mkdirSync(dir, { recursive: true });
  const worktree = join(dir, task.id);
  await keepFolder(project.repo_path);
  await worktreeTurn(project, async () => {
    await git(project.repo_path, 'worktree', 'prune');
    const exists = await git(project.repo_path, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`).then(() => true, () => false);
    if (exists) await git(project.repo_path, 'worktree', 'add', worktree, branch);
    else await git(project.repo_path, 'worktree', 'add', '-b', branch, worktree, project.base_branch);
  });
  return { worktree, branch, made: true };
}

export const forkPointOf = async (project: Pick<GitProject, 'base_branch'>, worktree: string): Promise<string> => (await git(worktree, 'merge-base', project.base_branch, 'HEAD')).trim();
const listed = (out: string): string[] => out.split('\n').map((line) => line.trim()).filter(Boolean);
export async function changedPaths(project: Pick<GitProject, 'base_branch'>, worktree: string): Promise<string[]> {
  const fork = await forkPointOf(project, worktree);
  const tracked = listed(await git(worktree, 'diff', '--name-only', fork));
  const untracked = listed(await git(worktree, 'ls-files', '--others', '--exclude-standard'));
  return [...new Set([...tracked, ...untracked])].sort();
}

export async function throwawayCopy(project: GitProject, branch: string | null, name: string): Promise<string> {
  const dir = join(TRIALS_HOME, project.id);
  mkdirSync(dir, { recursive: true });
  const copy = join(dir, name);
  const ownBranch = branch ? await git(project.repo_path, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`).then(() => true, () => false) : false;
  await worktreeTurn(project, () => git(project.repo_path, 'worktree', 'add', '--detach', copy, ownBranch && branch ? branch : project.base_branch));
  return copy;
}

export async function dropWorktree(project: GitProject, worktree: string): Promise<void> {
  await worktreeTurn(project, () => git(project.repo_path, 'worktree', 'remove', '--force', worktree));
}

export async function hasChanges(project: GitProject, worktree: string): Promise<boolean> {
  if ((await git(worktree, 'status', '--porcelain')).trim()) return true;
  return Number((await git(worktree, 'rev-list', '--count', `${project.base_branch}..HEAD`)).trim()) > 0;
}

export async function taskDiff(project: GitProject, task: GitTask): Promise<string> {
  const { worktree } = task;
  if (!worktree || !existsSync(worktree)) return '';
  return inTurn(worktree, async () => git(worktree, 'diff', '--cached', await stageAll(project, worktree)));
}

export async function baseTexts(project: GitProject, task: GitTask, paths: string[]): Promise<Map<string, string | null>> {
  const { worktree } = task;
  const texts = new Map<string, string | null>();
  if (!worktree || !existsSync(worktree)) return texts;
  const base = (await git(worktree, 'merge-base', project.base_branch, 'HEAD')).trim();
  for (const path of paths) texts.set(path, await git(worktree, 'show', `${base}:${path}`).catch(() => null));
  return texts;
}

export interface FileChange { path: string; added: number | null; removed: number | null }
export async function taskChanges(project: GitProject, task: GitTask): Promise<FileChange[] | null> {
  const { worktree } = task;
  if (!worktree || !existsSync(worktree)) return null;
  return filesOf(await inTurn(worktree, async () => git(worktree, 'diff', '--cached', '--numstat', await stageAll(project, worktree))));
}

const counted = (n: string | undefined) => (n && /^\d+$/.test(n) ? Number(n) : null);
export const filesOf = (numstat: string): FileChange[] => numstat.split('\n').filter(Boolean).map((line) => { const [added, removed, ...path] = line.split('\t'); return { path: path.join('\t'), added: counted(added), removed: counted(removed) }; });

export async function stageAll(project: GitProject, worktree: string): Promise<string> {
  await git(worktree, 'add', '-A');
  return (await git(worktree, 'merge-base', project.base_branch, 'HEAD')).trim();
}

export class MergeConflict extends Error {
  constructor(message: string, readonly files: string[] = []) { super(message); }
}
const conflictedFiles = async (worktree: string): Promise<string[]> => (await git(worktree, 'diff', '--name-only', '--diff-filter=U')).split('\n').filter(Boolean);

export async function branchFrom(repoPath: string, branch: string, from: string): Promise<void> {
  await git(repoPath, 'branch', '--force', branch, from);
}

export async function mergeBranchIn(worktree: string, branch: string): Promise<string[]> {
  return inTurn(worktree, async () => {
    try { await gitWith(worktree, asDuckDock, ['merge', '--no-ff', '--no-edit', branch]); return []; } catch {
      const clashing = await conflictedFiles(worktree);
      await git(worktree, 'merge', '--abort').catch(() => '');
      return clashing.length ? clashing : [branch];
    }
  });
}

export const COMMIT_SUBJECT_CHARS = 72;
const subjectOf = (text: string): string => (text.split('\n').find((line) => line.trim())?.trim() ?? '').slice(0, COMMIT_SUBJECT_CHARS);
export type CommitWriter = (staged: string) => Promise<string>;
export async function commitWork(worktree: string, message: string | CommitWriter): Promise<boolean> {
  return inTurn(worktree, async () => {
    await git(worktree, 'add', '-A');
    const staged = await git(worktree, 'diff', '--cached', '--stat');
    if (!staged.trim()) return false;
    const text = typeof message === 'string' ? subjectOf(message) || message : await message(staged);
    await gitWith(worktree, asDuckDock, ['commit', '--quiet', '-m', text]);
    return true;
  });
}

export async function commitPending(task: GitTask): Promise<string> {
  if (!task.worktree || !task.branch || !existsSync(task.worktree)) throw new Error(m().noWorktree);
  await commitWork(task.worktree, task.title);
  return task.worktree;
}

export async function syncWithBase(project: GitProject, task: GitTask, target = project.base_branch): Promise<boolean> {
  await keepFolder(project.repo_path);
  const worktree = await commitPending(task);
  const behind = Number((await git(worktree, 'rev-list', '--count', `HEAD..${target}`)).trim());
  if (!behind) return false;
  try {
    await git(worktree, 'merge', '--no-edit', target);
  } catch {
    const files = await conflictedFiles(worktree);
    await git(worktree, 'merge', '--abort').catch(() => {});
    throw new MergeConflict(m().mergeConflict(target), files);
  }
  return true;
}

async function onBranchAndClean(project: GitProject, branch: string): Promise<void> {
  const current = (await git(project.repo_path, 'rev-parse', '--abbrev-ref', 'HEAD')).trim();
  if (current !== branch) throw new Error(m().wrongBranch(current, branch));
  const dirty = await git(project.repo_path, 'status', '--porcelain', '--untracked-files=no');
  if (dirty.trim()) throw new Error(m().repoDirty);
}

const undoneAs = (task: Pick<GitTask, 'branch'>) => `Undo ${task.branch}:`;
const lastWith = async (project: GitProject, pattern: string, ...range: string[]) =>
  (await git(project.repo_path, 'rev-list', '--first-parent', '-1', '--fixed-strings', `--grep=${pattern}`, ...(range.length ? range : [project.base_branch]))).trim();

export interface Merged { merged: boolean; undone: boolean }
const deliveryOf = (task: Pick<GitTask, 'delivered'>) => deliveredOf(task.delivered);

export async function mergedState(project: GitProject, task: GitTask): Promise<Merged> {
  if (!task.branch) return { merged: false, undone: false };
  const delivery = deliveryOf(task);
  const into = delivery?.into ?? project.base_branch;
  const merge = delivery ? (delivery.after !== delivery.before ? delivery.after : '') : await lastWith(project, `Merge ${task.branch}:`).catch(() => '');
  if (!merge) return { merged: false, undone: false };
  return { merged: true, undone: !!(await lastWith(project, undoneAs(task), `${merge}..${into}`).catch(() => '')) };
}

async function revertDelivery(project: GitProject, task: GitTask): Promise<string> {
  const delivery = deliveryOf(task);
  if (!delivery) {
    await git(project.repo_path, 'revert', '--no-commit', '-m', '1', await lastWith(project, `Merge ${task.branch}:`));
    return project.base_branch;
  }
  const range = delivery.method === 'merge' ? ['-m', '1', delivery.after] : delivery.method === 'squash' ? [delivery.after] : [`${delivery.before}..${delivery.after}`];
  await git(project.repo_path, 'revert', '--no-commit', ...range);
  return delivery.into;
}

export async function undoMerge(project: GitProject, task: GitTask): Promise<void> {
  await keepFolder(project.repo_path);
  await onBranchAndClean(project, deliveryOf(task)?.into ?? project.base_branch);
  try {
    await revertDelivery(project, task);
    await gitPlacing(project.repo_path, {}, ['commit', '--quiet', '-m', `${undoneAs(task)} ${task.title}`]);
  } catch {
    await git(project.repo_path, 'revert', '--abort').catch(() => {});
    throw new MergeConflict(m().undoConflict(deliveryOf(task)?.into ?? project.base_branch));
  }
}

const SNAPSHOT_REFS = 'refs/duckdock/snapshots';
export const SNAPSHOT_DAYS = 30;
export interface Snapshot { id: string; title: string; taken: number }

const workingTree = (worktree: string): Promise<string> => inTurn(worktree, async () => { await git(worktree, 'add', '-A'); return (await git(worktree, 'write-tree')).trim(); });
async function looseCommit(worktree: string, message: string): Promise<string> {
  return (await git(worktree, 'commit-tree', await workingTree(worktree), '-p', 'HEAD', '-m', message)).trim();
}

export interface Revision { head: string; tree: string; base: string; uncommitted: boolean }
export async function revisionOf(project: Pick<GitProject, 'base_branch'>, worktree: string | null): Promise<Revision | null> {
  if (!worktree || !existsSync(worktree)) return null;
  const tree = await workingTree(worktree);
  const head = (await git(worktree, 'rev-parse', 'HEAD')).trim();
  const committed = (await git(worktree, 'rev-parse', 'HEAD^{tree}')).trim();
  const base = (await git(worktree, 'rev-parse', '--verify', '--quiet', project.base_branch).catch(() => '')).trim();
  return { head, tree, base, uncommitted: tree !== committed };
}
export async function snapshotWorktree(project: GitProject, task: GitTask): Promise<boolean> {
  const { worktree } = task;
  if (!worktree || !existsSync(worktree) || !(await hasChanges(project, worktree))) return false;
  const tip = await looseCommit(worktree, task.title);
  await git(project.repo_path, 'update-ref', `${SNAPSHOT_REFS}/${task.id}`, tip);
  return true;
}

export async function listSnapshots(project: GitProject): Promise<Snapshot[]> {
  const out = await git(project.repo_path, 'for-each-ref', '--sort=-committerdate', '--format=%(refname)%09%(committerdate:unix)%09%(contents:subject)', SNAPSHOT_REFS);
  return out.split('\n').filter(Boolean).map((line) => { const [ref = '', taken = '0', ...title] = line.split('\t'); return { id: ref.slice(SNAPSHOT_REFS.length + 1), title: title.join('\t'), taken: Number(taken) * SECOND_MS }; });
}

export async function restoreSnapshot(project: GitProject, id: string): Promise<string> {
  const branch = `duckdock/restored-${id}`;
  await git(project.repo_path, 'branch', '--force', branch, `${SNAPSHOT_REFS}/${id}`);
  return branch;
}

export async function expireSnapshots(project: GitProject, now = Date.now()): Promise<void> {
  for (const s of await listSnapshots(project)) if (now - s.taken > SNAPSHOT_DAYS * DAY_MS) await git(project.repo_path, 'update-ref', '-d', `${SNAPSHOT_REFS}/${s.id}`);
}

export async function removeWorktree(project: GitProject, task: GitTask): Promise<void> {
  const { worktree } = task;
  if (worktree && existsSync(worktree)) await worktreeTurn(project, () => git(project.repo_path, 'worktree', 'remove', '--force', worktree));
  await forgetStepStart(project.repo_path, task.id);
}

export async function dropTaskCopy(project: GitProject, task: GitTask): Promise<void> {
  await removeWorktree(project, task);
  if (task.branch?.startsWith(TASK_BRANCHES)) await git(project.repo_path, 'branch', '-D', task.branch);
}


export interface MergeOutlook { behind: number; ahead: number; files: number; conflicts: string[]; uncommitted: boolean }
export async function mergeState(project: GitProject, task: GitTask, target = project.base_branch): Promise<MergeOutlook> {
  const { worktree } = task;
  if (!worktree || !existsSync(worktree)) return { behind: 0, ahead: 0, files: 0, conflicts: [], uncommitted: false };
  const tip = await looseCommit(worktree, 'state');
  const counted = async (range: string) => Number((await git(worktree, 'rev-list', '--count', range)).trim());
  const behind = await counted(`${tip}..${target}`);
  const ahead = await counted(`${target}..HEAD`);
  const files = (await git(worktree, 'diff', '--name-only', `${target}...${tip}`)).split('\n').filter(Boolean).length;
  const treeOf = async (commit: string) => (await git(worktree, 'rev-parse', `${commit}^{tree}`)).trim();
  const uncommitted = (await treeOf(tip)) !== (await treeOf('HEAD'));
  if (!behind) return { behind, ahead, files, conflicts: [], uncommitted };
  const out = await new Promise<{ ok: boolean; text: string }>((resolve) => {
    execFile('git', ['merge-tree', '--write-tree', '--name-only', '--no-messages', target, tip], { cwd: worktree, maxBuffer: MERGE_TREE_OUTPUT_BYTES }, (err, stdout) => resolve({ ok: !err, text: stdout }));
  });
  return { behind, ahead, files, conflicts: out.ok ? [] : out.text.split('\n').slice(1).map((l) => l.trim()).filter(Boolean), uncommitted };
}

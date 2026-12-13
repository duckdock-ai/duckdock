import { git, inTurn } from './gitRun.js';

const STEP_REFS = 'refs/duckdock/step';
export const stepRef = (taskId: string) => `${STEP_REFS}/${taskId}`;

export async function markStepStart(worktree: string, taskId: string): Promise<void> {
  await inTurn(worktree, async () => {
    await git(worktree, 'add', '-A');
    const tree = (await git(worktree, 'write-tree')).trim();
    const head = (await git(worktree, 'rev-parse', '--verify', '--quiet', 'HEAD').catch(() => '')).trim();
    const commit = (await git(worktree, 'commit-tree', tree, ...(head ? ['-p', head] : []), '-m', 'step start')).trim();
    await git(worktree, 'update-ref', stepRef(taskId), commit);
  });
}

export const forgetStepStart = (repo: string, taskId: string) => git(repo, 'update-ref', '-d', stepRef(taskId)).then(() => undefined, () => undefined);

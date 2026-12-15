import { repoSettingsChanged, trustsRepoSettings } from '../agents/adapters/projectRules.js';
import type { Project } from '../db.js';
import { carriedOf } from '../projects/carried.js';

export async function repoSettingsNow(project: Project, worktree: string): Promise<boolean> {
  if (!trustsRepoSettings(project)) return false;
  return !(await repoSettingsChanged(worktree, project.base_branch, { folder: project.repo_path, paths: carriedOf(project) }));
}

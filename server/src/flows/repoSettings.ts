import { filesAt, isRulesPath, repoSettingsChanged, rulesChanged, trustsRepoSettings, workingCopy, type RulesFiles } from '../agents/adapters/projectRules.js';
import type { Project } from '../db.js';
import { forkPointOf } from '../platform/git.js';
import { carriedOf } from '../projects/carried.js';
import { isGuidePath } from './projectGuides.js';

const keptOf = (project: Project) => ({ folder: project.repo_path, paths: carriedOf(project) });

export async function repoSettingsNow(project: Project, worktree: string): Promise<boolean> {
  if (!trustsRepoSettings(project)) return false;
  return !(await repoSettingsChanged(worktree, project.base_branch, keptOf(project)));
}

export interface RunRules { files: RulesFiles; held: boolean }
const IN_PLACE: RunRules = { files: workingCopy, held: false };
const readByAgents = (path: string): boolean => isRulesPath(path) || isGuidePath(path);

export async function rulesOfRun(project: Project, worktree: string, inPlace: boolean): Promise<RunRules> {
  if (inPlace) return IN_PLACE;
  const base = await forkPointOf(project, worktree);
  const [files, held] = await Promise.all([filesAt(worktree, base, readByAgents), rulesChanged(worktree, project.base_branch, keptOf(project))]);
  return { files, held };
}

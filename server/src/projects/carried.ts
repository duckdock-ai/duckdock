import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, isAbsolute, join, normalize } from 'node:path';
import { z } from 'zod';
import type { Project } from '../db.js';
import { git } from '../platform/git.js';
import { readJson } from '../platform/stored.js';

export const MAX_CARRIED = 50;
const MAX_PATH_CHARS = 300;
const inside = (path: string) => !isAbsolute(path) && !normalize(path).split(/[\\/]/).some((part) => part === '..' || part === '.git');
export const carriedPath = z.string().trim().min(1).max(MAX_PATH_CHARS).refine(inside);
const stored = z.array(z.string());

export const carriedOf = (project: Pick<Project, 'carried'>): string[] => readJson(project.carried, stored, []);

export async function carryFiles(project: Project, worktree: string): Promise<{ copied: string[]; skipped: string[] }> {
  const copied: string[] = [];
  const skipped: string[] = [];
  for (const path of carriedOf(project)) {
    const from = join(project.repo_path, path);
    const ignored = existsSync(from) && await git(project.repo_path, 'check-ignore', '-q', '--', path).then(() => true, () => false);
    if (!ignored) { skipped.push(path); continue; }
    const to = join(worktree, path);
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to, { recursive: true });
    copied.push(path);
  }
  return { copied, skipped };
}

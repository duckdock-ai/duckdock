import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { z } from 'zod';
import type { Project } from '../db.js';
import { git } from '../platform/git.js';
import { placeInside, staysInside } from '../platform/pathGuard.js';
import { readJson } from '../platform/stored.js';

export const MAX_CARRIED = 50;
const MAX_PATH_CHARS = 300;
const inside = (path: string) => !isAbsolute(path) && staysInside(path);
export const carriedPath = z.string().trim().min(1).max(MAX_PATH_CHARS).refine(inside);
const stored = z.array(z.string());

export const carriedOf = (project: Pick<Project, 'carried'>): string[] => readJson(project.carried, stored, []);

export async function carryFiles(project: Project, worktree: string): Promise<{ copied: string[]; skipped: string[] }> {
  const copied: string[] = [];
  const skipped: string[] = [];
  for (const path of carriedOf(project)) {
    const from = placeInside(project.repo_path, path);
    const ignored = !!from && existsSync(from) && await git(project.repo_path, 'check-ignore', '-q', '--', path).then(() => true, () => false);
    const to = placeInside(worktree, path);
    if (!from || !ignored || !to) { skipped.push(path); continue; }
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to, { recursive: true });
    copied.push(path);
  }
  return { copied, skipped };
}

import { statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getProject, type Task } from '../db.js';
import { fileInside } from '../platform/fileInside.js';
import { gitBytes } from '../platform/gitRun.js';
import { deliveredOf } from '../platform/merge.shared.js';
import { pathParts, staysInside } from '../platform/pathGuard.js';

const MIB = 1_048_576;
const MAX_SERVED_MIB = 32;
export const MAX_SERVED_BYTES = MAX_SERVED_MIB * MIB;

export interface CopyFile { bytes: Uint8Array<ArrayBuffer>; at: number }

async function fromCopy(worktree: string, path: string): Promise<CopyFile | null> {
  const file = fileInside(worktree, join(worktree, path));
  if (!file) return null;
  const stat = statSync(file);
  if (stat.size > MAX_SERVED_BYTES) return null;
  return { bytes: new Uint8Array(await readFile(file)), at: stat.mtimeMs };
}

const quietly = <T>(work: Promise<T>): Promise<T | null> => work.catch((): null => null);
async function fromCommit(repo: string, commit: string, path: string, at: number): Promise<CopyFile | null> {
  const object = `${commit}:${path}`;
  const size = Number(new TextDecoder().decode(await gitBytes(repo, ['cat-file', '-s', object])).trim());
  if (!Number.isFinite(size) || size > MAX_SERVED_BYTES) return null;
  return { bytes: new Uint8Array(await gitBytes(repo, ['cat-file', 'blob', object])), at };
}

export function pathInCopy(asked: string): string | null {
  return staysInside(asked) ? pathParts(asked).join('/') : null;
}

export async function copyFile(task: Task, asked: string): Promise<CopyFile | null> {
  const path = pathInCopy(asked);
  if (!path) return null;
  if (task.worktree) return fromCopy(task.worktree, path);
  const project = getProject(task.project_id);
  const delivered = deliveredOf(task.delivered);
  if (!project) return null;
  if (delivered) return quietly(fromCommit(project.repo_path, delivered.after, path, delivered.at));
  return task.branch ? quietly(fromCommit(project.repo_path, task.branch, path, task.updated)) : null;
}

export function copyFileTime(task: Task, path: string): number | null {
  if (!task.worktree) return deliveredOf(task.delivered)?.at ?? task.updated;
  const file = fileInside(task.worktree, join(task.worktree, path));
  return file ? statSync(file).mtimeMs : null;
}

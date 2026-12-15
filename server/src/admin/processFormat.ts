import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { git } from '../platform/git.js';
import type { ProcessModel } from './processModel.js';

export type ProcessFiles = Record<string, string>;
export interface ProcessFormat { dir: string; main: string; owns: (path: string) => boolean; read: (files: ProcessFiles) => ProcessModel; write: (model: ProcessModel) => ProcessFiles }

export function filesInFolder(folder: string, format: ProcessFormat): ProcessFiles {
  const root = join(folder, format.dir);
  if (!existsSync(root)) return {};
  const paths = readdirSync(root, { recursive: true, encoding: 'utf8' }).map((name) => relative(folder, join(root, name))).filter(format.owns).sort();
  return Object.fromEntries(paths.map((path) => [path, readFileSync(join(folder, path), 'utf8')]));
}

export async function filesAtBranch(repo: string, branch: string, format: ProcessFormat): Promise<ProcessFiles> {
  const listed = await git(repo, 'ls-tree', '-r', '--name-only', branch, '--', format.dir).catch(() => '');
  const files: ProcessFiles = {};
  for (const path of listed.split('\n').map((line) => line.trim()).filter(format.owns)) files[path] = await git(repo, 'show', `${branch}:${path}`);
  return files;
}

import { z } from 'zod';
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { getProject, getTask, type Project } from '../db.js';
import { inside } from '../models/manifest.js';
import { CommandError, define } from '../platform/command.js';
import { git } from '../platform/gitRun.js';
import { isGitFolderName, touchesGitFolder } from '../platform/pathGuard.js';
import { cache } from '../platform/cache.js';
import { m } from '../platform/i18n.js';
import { filePlace, foundFiles, matchingFiles } from './fileLinks.shared.js';

const MAX_REF_CHARS = 400;
const KIB = 1024;
const MAX_FILE_KIB = 512;
export const MAX_FILE_BYTES = MAX_FILE_KIB * KIB;
export const SNIFF_BYTES = 8000;
const MAX_ENTRIES = 2000;
const NUL = 0;

export interface FolderEntry { name: string; path: string; dir: boolean; size: number }
export interface Folder { path: string; entries: FolderEntry[]; cut: boolean }
export interface FileText { path: string; text: string; lines: number; size: number; cut: boolean; binary: boolean }

export const place = { project_id: z.string(), task_id: z.string().optional().describe('Read the working copy of this task and not the project folder.') };

export function rootOf(projectId: string, taskId: string | undefined): string {
  const project: Project | undefined = getProject(projectId);
  if (!project) throw new CommandError('not_found', m().projectMissing);
  if (!taskId) return project.repo_path;
  const task = getTask(taskId);
  if (!task || task.project_id !== project.id) throw new CommandError('not_found', m().taskNotFound);
  if (!task.worktree) throw new CommandError('invalid', m().taskHasNoCopy);
  return task.worktree;
}

export function within(root: string, path: string): string {
  const asked = inside(root, path);
  if (!asked || touchesGitFolder(path)) throw new CommandError('invalid', m().fileOutside(path));
  let real: string;
  try { real = realpathSync(asked); } catch { throw new CommandError('not_found', m().fileMissing(path)); }
  const base = realpathSync(root);
  if (real !== base && !real.startsWith(base + sep)) throw new CommandError('invalid', m().fileOutside(path));
  return real;
}

export async function ignoredOf(root: string, paths: string[]): Promise<Set<string>> {
  if (!paths.length) return new Set();
  const said = await git(root, 'check-ignore', '--', ...paths).catch(() => '');
  return new Set(said.split('\n').filter(Boolean));
}

const firstName = (inner: string): string => inner.split('/', 1)[0] ?? inner;
async function carriedIn(root: string, path: string): Promise<Set<string> | null> {
  const prefix = path ? `${path.replace(/\/+$/, '')}/` : '';
  const said = await git(root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', prefix || '.').catch(() => null);
  if (said === null) return null;
  return new Set(said.split('\0').filter((file) => file.startsWith(prefix) && file.length > prefix.length).map((file) => firstName(file.slice(prefix.length))));
}

export const projectFiles = define({
  name: 'project.files',
  effect: 'read',
  description: 'List one folder of a project (or of a task\'s working copy): the folders and files directly in it that git tracks or would track: nothing git ignores and no folder that holds none of them. path is relative to the project folder; empty for its top.',
  input: z.object({ ...place, path: z.string().default('') }),
  run: async ({ project_id, task_id, path }): Promise<Folder> => {
    const root = rootOf(project_id, task_id);
    const folder = within(root, path);
    if (!statSync(folder).isDirectory()) throw new CommandError('invalid', m().fileNotFolder(path));
    const names = readdirSync(folder, { withFileTypes: true }).filter((e) => !isGitFolderName(e.name) && (e.isDirectory() || e.isFile()));
    const listed = names.slice(0, MAX_ENTRIES).map((e) => ({ name: e.name, path: path ? `${path.replace(/\/+$/, '')}/${e.name}` : e.name, dir: e.isDirectory() }));
    const carried = await carriedIn(root, path);
    const entries = listed.filter((e) => !carried || carried.has(e.name)).map((e) => ({ ...e, size: e.dir ? 0 : statSync(join(folder, e.name)).size }));
    entries.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
    return { path, entries, cut: names.length > MAX_ENTRIES };
  },
});

export const projectFile = define({
  name: 'project.file',
  effect: 'read',
  description: 'Read one text file of a project (or of a task\'s working copy) by its path relative to the project folder. Files git ignores are not read. A long file comes cut, and says so.',
  input: z.object({ ...place, path: z.string().min(1) }),
  run: async ({ project_id, task_id, path }): Promise<FileText> => {
    const root = rootOf(project_id, task_id);
    const file = within(root, path);
    const stat = statSync(file);
    if (!stat.isFile()) throw new CommandError('invalid', m().fileNotFile(path));
    if ((await ignoredOf(root, [path])).size) throw new CommandError('forbidden', m().fileIgnored(path));
    const bytes = readFileSync(file).subarray(0, MAX_FILE_BYTES);
    const binary = bytes.subarray(0, SNIFF_BYTES).includes(NUL);
    const text = binary ? '' : bytes.toString('utf8');
    return { path, text, lines: text ? text.split('\n').length : 0, size: stat.size, cut: stat.size > MAX_FILE_BYTES, binary };
  },
});

const LISTED_FRESH_MS = 5_000;
const MAX_LISTED_FOLDERS = 100;
const listed = cache<string[]>({ name: 'projects.files', ttlMs: LISTED_FRESH_MS, maxEntries: MAX_LISTED_FOLDERS });
const filesOf = (root: string): Promise<string[]> => listed.load(root, async () => (await git(root, 'ls-files', '--cached', '--others', '--exclude-standard')).split('\n').filter(Boolean));

export const projectFindFile = define({
  name: 'project.find_file',
  effect: 'read',
  description: 'Find the file a reference in a text points at, in a project folder (or a task\'s working copy). ref is a path, whole or only its ending, with optional lines: src/app.ts, app.ts:12, app.ts:12-20, app.ts#L12-L20. Answers the path and lines read from it and every file that matches: one means the file is found, several mean the reference fits more than one, none means there is no such file.',
  input: z.object({ ...place, ref: z.string().min(1).max(MAX_REF_CHARS) }),
  run: async ({ project_id, task_id, ref }) => {
    const asked = filePlace(ref) ?? { path: ref, from: 0, to: 0 };
    return { ...asked, matches: matchingFiles(await filesOf(rootOf(project_id, task_id)), asked.path) };
  },
});

export const projectSearchFiles = define({
  name: 'project.search_files',
  effect: 'read',
  description: 'Search the files of a project (or of a task\'s working copy) by words of their path: every word must be in the path, and files whose name matches come first. Files git ignores are left out.',
  input: z.object({ ...place, query: z.string().max(MAX_REF_CHARS) }),
  run: async ({ project_id, task_id, query }) => ({ files: foundFiles(await filesOf(rootOf(project_id, task_id)), query) }),
});

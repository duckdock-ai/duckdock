import { z } from 'zod';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { getProject } from '../db.js';
import { inside } from '../models/manifest.js';
import { CommandError, define } from '../platform/command.js';
import { git } from '../platform/gitRun.js';
import { stepRef } from '../platform/git.js';
import { m } from '../platform/i18n.js';
import { CHANGE_MODES, GONE_STAMP, type ChangeKind, type ChangeMode, type ChangedFile, type Changes, type FileChange } from './changes.shared.js';
import { MAX_FILE_BYTES, SNIFF_BYTES, place, rootOf, within } from './files.js';

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const MAX_CHANGED = 1000;
const NUL = '\0';
const NUL_BYTE = 0;
const NUMSTAT_PARTS = 3;

const mode = z.enum(CHANGE_MODES).default('working').describe("working: what differs from the last commit. branch: everything this branch changed since it left the base branch, committed or not. step: only what the task's last agent step changed (needs task_id; the copy is recorded when each agent step starts).");
const kindOf = (letter: string): ChangeKind => (letter.startsWith('A') ? 'added' : letter.startsWith('D') ? 'deleted' : 'modified');
const counted = (text: string) => (text === '-' ? 0 : Number.parseInt(text, 10) || 0);
const said = (root: string, ...args: string[]) => git(root, ...args).then((out) => out.trim(), () => '');

async function comparedWith(root: string, base: string, asked: ChangeMode, taskId: string | undefined): Promise<string> {
  if (asked === 'step') {
    const start = taskId ? await said(root, 'rev-parse', '--verify', '--quiet', stepRef(taskId)) : '';
    if (!start) throw new CommandError('not_found', m().noStepStart);
    return start;
  }
  const head = await said(root, 'rev-parse', '--verify', '--quiet', 'HEAD');
  if (!head) return EMPTY_TREE;
  if (asked === 'working') return head;
  return (await said(root, 'merge-base', base, 'HEAD')) || head;
}

const looksBinary = (bytes: Buffer | null): boolean => bytes?.subarray(0, SNIFF_BYTES).includes(NUL_BYTE) ?? false;

function bytesOf(root: string, path: string): Buffer | null {
  if (!existsSync(join(root, path))) return null;
  const present = within(root, path);
  return statSync(present).isFile() ? readFileSync(present) : null;
}

function linesOf(root: string, path: string): number {
  const file = join(root, path);
  const stat = statSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size > MAX_FILE_BYTES) return 0;
  const bytes = readFileSync(file);
  if (bytes.subarray(0, SNIFF_BYTES).includes(NUL_BYTE)) return 0;
  const text = bytes.toString('utf8');
  return text ? text.replace(/\n$/, '').split('\n').length : 0;
}

async function changedFiles(root: string, ref: string): Promise<ChangedFile[]> {
  const [names, stats, fresh] = await Promise.all([
    git(root, 'diff', '--no-renames', '--name-status', '-z', ref),
    git(root, 'diff', '--no-renames', '--numstat', '-z', ref),
    git(root, 'ls-files', '--others', '--exclude-standard', '-z'),
  ]);
  const numbers = new Map<string, { additions: number; deletions: number }>();
  for (const row of stats.split(NUL).filter(Boolean)) {
    const parts = row.split('\t');
    if (parts.length >= NUMSTAT_PARTS) numbers.set(parts.slice(NUMSTAT_PARTS - 1).join('\t'), { additions: counted(parts[0] ?? ''), deletions: counted(parts[1] ?? '') });
  }
  const listed = names.split(NUL).filter(Boolean);
  const tracked: ChangedFile[] = [];
  for (let i = 0; i + 1 < listed.length; i += 2) {
    const path = listed[i + 1] ?? '';
    tracked.push({ path, status: kindOf(listed[i] ?? ''), additions: numbers.get(path)?.additions ?? 0, deletions: numbers.get(path)?.deletions ?? 0, stamp: GONE_STAMP });
  }
  const untracked = fresh.split(NUL).filter(Boolean).map((path): ChangedFile => ({ path, status: 'added', additions: linesOf(root, path), deletions: 0, stamp: GONE_STAMP }));
  return [...tracked, ...untracked].sort((a, b) => a.path.localeCompare(b.path));
}

async function stamped(root: string, files: ChangedFile[]): Promise<ChangedFile[]> {
  const present = files.filter((file) => file.status !== 'deleted' && statSync(join(root, file.path), { throwIfNoEntry: false })?.isFile());
  if (!present.length) return files;
  const ids = (await git(root, 'hash-object', '--', ...present.map((file) => file.path)).catch(() => '')).split('\n');
  const stamps = new Map(present.map((file, i) => [file.path, ids[i] ?? GONE_STAMP]));
  return files.map((file) => ({ ...file, stamp: stamps.get(file.path) ?? GONE_STAMP }));
}

function baseOf(projectId: string): string {
  const project = getProject(projectId);
  if (!project) throw new CommandError('not_found', m().projectMissing);
  return project.base_branch;
}

export const projectChanges = define({
  name: 'project.changes',
  effect: 'read',
  description: 'List the files a project folder (or a task\'s working copy) has changed, with the lines added and removed in each and a stamp of its present content (it changes whenever the file does), the current branch and the base branch. Files git ignores are left out.',
  input: z.object({ ...place, mode }),
  run: async ({ project_id, task_id, mode: asked }): Promise<Changes> => {
    const root = rootOf(project_id, task_id);
    const base = baseOf(project_id);
    const all = await changedFiles(root, await comparedWith(root, base, asked, task_id));
    const shown = await stamped(root, all.slice(0, MAX_CHANGED));
    return { mode: asked, branch: await said(root, 'symbolic-ref', '--quiet', '--short', 'HEAD'), base, files: shown, cut: all.length > MAX_CHANGED };
  },
});

export const projectChange = define({
  name: 'project.change',
  effect: 'read',
  description: 'Read one changed file of a project folder (or of a task\'s working copy) as two texts: before the change and after it. A file that was added has no before; a deleted one has no after.',
  input: z.object({ ...place, mode, path: z.string().min(1) }),
  run: async ({ project_id, task_id, mode: asked, path }): Promise<FileChange> => {
    const root = rootOf(project_id, task_id);
    if (!inside(root, path)) throw new CommandError('invalid', m().fileOutside(path));
    const ref = await comparedWith(root, baseOf(project_id), asked, task_id);
    const before = await git(root, 'show', `${ref}:${path}`).catch(() => null);
    const bytes = bytesOf(root, path);
    if (before === null && bytes === null) throw new CommandError('not_found', m().fileMissing(path));
    const binary = looksBinary(bytes) || (before ?? '').slice(0, SNIFF_BYTES).includes(NUL);
    const cut = (bytes?.length ?? 0) > MAX_FILE_BYTES || (before?.length ?? 0) > MAX_FILE_BYTES;
    if (binary) return { path, before: null, after: null, binary, cut };
    return { path, before: before?.slice(0, MAX_FILE_BYTES) ?? null, after: bytes?.subarray(0, MAX_FILE_BYTES).toString('utf8') ?? null, binary, cut };
  },
});

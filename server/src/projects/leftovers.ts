import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { listProjects } from '../db.js';
import { CommandError, define, mayManage, type Actor } from '../platform/command.js';
import { FOLDER_KEY } from '../platform/folderHistory.js';
import { git } from '../platform/gitRun.js';
import { m } from '../platform/i18n.js';
import { SHADOWS, shadowOf } from '../platform/shadow.js';
import { WORKSPACES } from './sources.js';

const KINDS = ['history', 'workspace'] as const;
type Kind = (typeof KINDS)[number];
export interface Leftover { id: string; kind: Kind; name: string; folder: string; bytes: number; changed: number }

const ROOTS: Record<Kind, string> = { history: SHADOWS, workspace: WORKSPACES };
const entries = (root: string) => (existsSync(root) ? readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name) : []);

async function bytesOf(path: string): Promise<number> {
  const info = await stat(path).catch(() => null);
  if (!info) return 0;
  if (!info.isDirectory()) return info.size;
  const inside = await readdir(path).catch(() => []);
  return (await Promise.all(inside.map((name) => bytesOf(join(path, name))))).reduce((sum, size) => sum + size, 0);
}

function inUse(): Set<string> {
  const projects = listProjects();
  return new Set([...projects.map((project) => shadowOf(project.repo_path)), ...projects.map((project) => resolve(project.repo_path))]);
}

async function described(kind: Kind, name: string): Promise<Leftover> {
  const path = join(ROOTS[kind], name);
  const folder = kind === 'history' ? (await git(path, 'config', '--get', FOLDER_KEY).catch(() => '')).trim() : path;
  return { id: `${kind}:${name}`, kind, name, folder, bytes: await bytesOf(path), changed: statSync(path).mtimeMs };
}

export async function leftovers(): Promise<Leftover[]> {
  const used = inUse();
  const free = KINDS.flatMap((kind) => entries(ROOTS[kind]).filter((name) => !used.has(join(ROOTS[kind], name))).map((name) => ({ kind, name })));
  return Promise.all(free.map(({ kind, name }) => described(kind, name)));
}

const manage = (actor: Actor) => { if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage); };

export const leftoversList = define({
  name: 'leftovers.list',
  effect: 'read',
  description: 'What deleted projects left on disk inside DuckDock: the kept history of a plain folder (the folder itself is elsewhere and is not listed) and the working folders of projects that had no folder of their own, with their files. Each with its size.',
  input: z.object({}),
  run: async (_, actor) => { manage(actor); return { left: await leftovers() }; },
});

export const leftoversRemove = define({
  name: 'leftovers.remove',
  effect: 'destructive',
  description: 'Delete one thing a deleted project left on disk, by its id from leftovers.list. A working folder goes with the files in it and cannot be brought back. Something a living project still uses is never deleted.',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor): Promise<{ ok: true }> => {
    manage(actor);
    const found = (await leftovers()).find((left) => left.id === id);
    if (!found) throw new CommandError('not_found', m().leftoverGone);
    rmSync(join(ROOTS[found.kind], found.name), { recursive: true, force: true });
    return { ok: true };
  },
});

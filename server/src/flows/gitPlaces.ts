import { lstatSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { real } from '../agents/adapters/duckdock/scope.js';
import { TASK_BRANCHES } from '../platform/git.js';

const POINTER = '.git';
const OBJECTS = 'objects';
const WORKTREES = 'worktrees';
const HOOKS = 'hooks';
const CONFIG = 'config';
const LOCK = '.lock';
const LOGS = 'logs';
const OWN_POINTERS = ['commondir', 'gitdir', 'HEAD', 'config.worktree'];
const BRANCH_REF = /^ref:\s*refs\/heads\/(\S+)\s*$/;
const POINTER_LINE = /^gitdir:\s*(.+)$/m;
const TASK_BRANCH_PARTS = 3;

export interface GitPlaces { write: string[]; denyWrite: string[] }

const inside = (path: string, folder: string) => path === folder || path.startsWith(folder + sep);
const fileAt = (path: string) => lstatSync(path, { throwIfNoEntry: false })?.isFile() === true;
const textOf = (path: string) => (fileAt(path) ? readFileSync(path, 'utf8') : '');

function ownAdminOf(worktree: string, store: string): string | null {
  const found = POINTER_LINE.exec(textOf(join(worktree, POINTER)))?.[1]?.trim();
  if (!found) return null;
  const admin = resolve(worktree, found);
  return inside(real(admin), real(join(store, WORKTREES))) && real(admin) !== real(join(store, WORKTREES)) ? admin : null;
}

function checkedOut(admin: string): string | null {
  return BRANCH_REF.exec(textOf(join(admin, 'HEAD')).trim())?.[1] ?? null;
}

const safeBranch = (branch: string): string[] | null => {
  const parts = branch.split('/');
  return parts.every((part) => part && part !== '.' && part !== '..') ? parts : null;
};

function ownRefs(store: string, branch: string): string[] {
  const parts = safeBranch(branch);
  if (!parts) return [];
  const ref = join('refs', 'heads', ...parts);
  const dedicated = branch.startsWith(TASK_BRANCHES) && parts.length >= TASK_BRANCH_PARTS;
  const own = dedicated ? [dirname(ref)] : [ref, `${ref}${LOCK}`];
  const folders = dedicated ? [dirname(ref), join(LOGS, dirname(ref))] : [join(LOGS, dirname(ref))];
  for (const folder of folders) mkdirSync(join(store, folder), { recursive: true });
  return [...own, ...own.map((place) => join(LOGS, place))].map((place) => join(store, place));
}

function personsCheckout(store: string, locked: string[]): GitPlaces {
  mkdirSync(join(store, HOOKS), { recursive: true });
  return { write: [store], denyWrite: locked };
}

export function gitPlacesOf(worktree: string, store: string, branch: string | null, ownCheckout = false): GitPlaces {
  const locked = [join(store, HOOKS), join(store, CONFIG)];
  const admin = ownAdminOf(worktree, store);
  if (!admin && ownCheckout) return personsCheckout(store, locked);
  if (!admin) return { write: [], denyWrite: inside(real(store), real(worktree)) ? [store] : locked };
  const own = branch ?? checkedOut(admin);
  return {
    write: [join(store, OBJECTS), admin, ...(own ? ownRefs(store, own) : [])],
    denyWrite: [...locked, join(worktree, POINTER), ...OWN_POINTERS.map((name) => join(admin, name))],
  };
}

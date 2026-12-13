import { existsSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export interface Scope {
  cwd: string;
  readRoots: string[];
  writeRoots: string[];
  scratch: string;
  reads: Map<string, number>;
}

export class OutOfScope extends Error {}

export function real(path: string): string {
  if (existsSync(path)) return realpathSync(path);
  const parent = dirname(path);
  return parent === path ? path : join(real(parent), basename(path));
}

const inside = (path: string, root: string) => path === root || path.startsWith(root + sep);

export function scopeOf(cwd: string, readable: string[], scratch: string): Scope {
  const root = real(cwd);
  return { cwd: root, readRoots: [root, ...readable.map(real), real(scratch)], writeRoots: [root], scratch: real(scratch), reads: new Map() };
}

export function reach(scope: Scope, asked: string, write: boolean): string {
  const path = real(isAbsolute(asked) ? asked : resolve(scope.cwd, asked));
  const roots = write ? scope.writeRoots : scope.readRoots;
  if (!roots.some((root) => inside(path, root))) throw new OutOfScope(`${asked} is outside the working copy; only paths inside ${scope.cwd} can be ${write ? 'changed' : 'read'}.`);
  return path;
}

export const shown = (scope: Scope, path: string): string => (inside(path, scope.cwd) ? relative(scope.cwd, path) || '.' : path);

export const changedAt = (path: string): number => statSync(path).mtimeMs;

export function readFirst(scope: Scope, path: string): string | null {
  if (!existsSync(path)) return null;
  const seen = scope.reads.get(path);
  if (seen === undefined) return `Read ${shown(scope, path)} before changing it.`;
  if (seen !== changedAt(path)) return `${shown(scope, path)} changed since you read it. Read it again before changing it.`;
  return null;
}

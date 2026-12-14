import { realpathSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';

const PATH_FIELDS = ['file_path', 'path', 'notebook_path'];
const GLOB_START = /[*?[{]/;

function real(path: string): string {
  try { return realpathSync(path); } catch { return dirname(path) === path ? path : resolve(real(dirname(path)), relative(dirname(path), path)); }
}
const inside = (root: string, path: string) => { const away = relative(real(root), real(path)); return away === '' || (!away.startsWith('..') && !isAbsolute(away)); };
const fixedPart = (pattern: string) => { const at = pattern.search(GLOB_START); return at < 0 ? pattern : dirname(pattern.slice(0, at + 1)); };

export function pathsOf(tool: string, input: Record<string, unknown>, cwd: string): string[] {
  const given = PATH_FIELDS.flatMap((field) => { const value = input[field]; return typeof value === 'string' && value ? [value] : []; });
  const pattern = input.pattern;
  const base = typeof input.path === 'string' && input.path ? resolve(cwd, input.path) : cwd;
  const globbed = tool === 'Glob' && typeof pattern === 'string' ? [resolve(base, fixedPart(pattern))] : [];
  return [...given.map((path) => resolve(cwd, path)), ...globbed];
}

export const outsideReach = (tool: string, input: Record<string, unknown>, roots: string[]): string | null => {
  const [cwd] = roots;
  if (!cwd) return null;
  return pathsOf(tool, input, cwd).find((path) => !roots.some((root) => inside(root, path))) ?? null;
};

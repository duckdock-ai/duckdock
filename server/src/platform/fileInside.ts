import { realpathSync, statSync } from 'node:fs';
import { sep } from 'node:path';

const realOf = (path: string): string | null => { try { return realpathSync(path); } catch { return null; } };

export function fileInside(root: string, path: string): string | null {
  const base = realOf(root);
  const target = realOf(path);
  if (!base || !target || (target !== base && !target.startsWith(base + sep))) return null;
  return statSync(target).isFile() ? target : null;
}

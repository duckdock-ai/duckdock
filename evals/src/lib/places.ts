import { mkdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export const CELL_ROOT_DEFAULT = '/tmp/duckdock-evals-cells';
const FORBIDDEN_ROOTS = [join(homedir(), '.claude'), join(homedir(), '.duckdock')];

export function cellRoot(): string {
  const root = resolve(process.env.EVAL_CELLS ?? CELL_ROOT_DEFAULT);
  if (FORBIDDEN_ROOTS.some((forbidden) => root.startsWith(forbidden))) throw new Error(`cells may not live under ${root}`);
  mkdirSync(root, { recursive: true });
  return realpathSync(root);
}

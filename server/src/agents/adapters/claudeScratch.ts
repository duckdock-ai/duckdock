import { existsSync, readdirSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import type { RunSpec } from './types.js';

const SETTINGS_FOLDER = '.claude';
const SANDBOX_SCRATCH = '.cc-writes';

interface Holders { runs: number; hadFolder: boolean }
const holders = new Map<string, Holders>();

function removeIfEmpty(path: string): void {
  try { if (readdirSync(path).length === 0) rmdirSync(path); } catch { return; }
}

function holdSandboxScratch(cwd: string): () => void {
  const folder = join(cwd, SETTINGS_FOLDER);
  const held = holders.get(cwd) ?? { runs: 0, hadFolder: existsSync(folder) };
  held.runs += 1;
  holders.set(cwd, held);
  return () => {
    held.runs -= 1;
    if (held.runs > 0) return;
    holders.delete(cwd);
    removeIfEmpty(join(folder, SANDBOX_SCRATCH));
    if (!held.hadFolder) removeIfEmpty(folder);
  };
}

const NOTHING_HELD = () => undefined;
export function sandboxScratchOf(spec: Pick<RunSpec, 'cwd' | 'isolation' | 'at'>): () => void {
  const local = !spec.at || spec.at.here;
  return spec.isolation && local ? holdSandboxScratch(spec.cwd) : NOTHING_HELD;
}

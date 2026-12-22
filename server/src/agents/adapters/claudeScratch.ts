import { existsSync, readdirSync, rmdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { real } from './duckdock/scope.js';
import { git } from '../../platform/gitRun.js';
import type { RunSpec } from './types.js';

const SETTINGS_FOLDER = '.claude';
const SANDBOX_SCRATCH = '.cc-writes';
const GIT_FOLDER = '.git';

interface Holders { runs: number; hadFolder: boolean }
const holders = new Map<string, Holders>();

function removeIfEmpty(path: string): void {
  try { if (readdirSync(path).length === 0) rmdirSync(path); } catch { return; }
}

function holdIn(place: string): () => void {
  const folder = join(place, SETTINGS_FOLDER);
  const held = holders.get(place) ?? { runs: 0, hadFolder: existsSync(folder) };
  held.runs += 1;
  holders.set(place, held);
  return () => {
    held.runs -= 1;
    if (held.runs > 0) return;
    holders.delete(place);
    removeIfEmpty(join(folder, SANDBOX_SCRATCH));
    if (!held.hadFolder) removeIfEmpty(folder);
  };
}

async function mainCheckoutOf(cwd: string): Promise<string | null> {
  const common = (await git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir').catch(() => '')).trim();
  return common && basename(common) === GIT_FOLDER ? dirname(common) : null;
}

const NOTHING_HELD = () => undefined;
export async function sandboxScratchOf(spec: Pick<RunSpec, 'cwd' | 'isolation' | 'at'>): Promise<() => void> {
  const local = !spec.at || spec.at.here;
  if (!spec.isolation || !local) return NOTHING_HELD;
  const main = await mainCheckoutOf(spec.cwd);
  const places = [...new Set([real(spec.cwd), ...(main ? [real(main)] : [])])];
  const releases = places.map(holdIn);
  return () => { for (const release of releases) release(); };
}

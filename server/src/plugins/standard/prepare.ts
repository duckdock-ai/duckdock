import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { jsonNode, readJson } from '../../platform/stored.js';
import { isNode } from '../../platform/jsonish.shared.js';

export interface BuildNeed { missing: ('modules' | 'build')[]; steps: string[] }

const PACKAGE = 'package.json';
const MODULES = 'node_modules';
const BUILD_SCRIPT = 'build';
const BUILT = ['dist', 'build', 'out', 'lib'];
const PACKAGE_MAX_BYTES = 262_144;
const MANAGERS: [string, string][] = [['pnpm-lock.yaml', 'pnpm'], ['bun.lock', 'bun'], ['bun.lockb', 'bun'], ['yarn.lock', 'yarn']];
const FALLBACK_MANAGER = 'npm';
const WORKSPACES = 'pnpm-workspace.yaml';
const RECURSIVE: Record<string, string> = { pnpm: '-r run build', npm: 'run build --workspaces --if-present', yarn: 'workspaces foreach -A run build', bun: 'run --filter "*" build' };
const SHIPPED_PNPM = 'corepack pnpm';
const scripts = z.object({ scripts: z.record(z.string(), z.unknown()).optional(), dependencies: z.record(z.string(), z.unknown()).optional(), devDependencies: z.record(z.string(), z.unknown()).optional(), workspaces: z.unknown().optional(), main: z.string().optional() });

const isFile = (path: string) => existsSync(path) && statSync(path).isFile();
const managerOf = (folder: string): string => MANAGERS.find(([lock]) => isFile(join(folder, lock)))?.[1] ?? FALLBACK_MANAGER;
const programOf = (manager: string): string => (manager === 'pnpm' && !Bun.which(manager) ? SHIPPED_PNPM : manager);

function builtAlready(folder: string, main: string | undefined): boolean {
  if (main) return existsSync(join(folder, main));
  return BUILT.some((name) => existsSync(join(folder, name)));
}

export function buildNeedOf(folder: string): BuildNeed | null {
  const file = join(folder, PACKAGE);
  if (!isFile(file) || statSync(file).size > PACKAGE_MAX_BYTES) return null;
  const read = readJson(readFileSync(file, 'utf8'), jsonNode);
  const pkg = read ? scripts.safeParse(read).data : undefined;
  if (!pkg) return null;
  const needsModules = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length > 0 && !existsSync(join(folder, MODULES));
  const builds = typeof pkg.scripts?.[BUILD_SCRIPT] === 'string';
  const needsBuild = builds && !builtAlready(folder, pkg.main);
  if (!needsModules && !needsBuild) return null;
  const manager = managerOf(folder);
  const program = programOf(manager);
  const workspace = isFile(join(folder, WORKSPACES)) || Array.isArray(pkg.workspaces) || isNode(pkg.workspaces);
  const recursive = workspace && RECURSIVE[manager] ? `${program} ${RECURSIVE[manager]}` : '';
  const steps = [`${program} install`, recursive, builds ? `${program} run ${BUILD_SCRIPT}` : ''].filter(Boolean);
  return { missing: [...(needsModules ? ['modules' as const] : []), ...(needsBuild ? ['build' as const] : [])], steps };
}


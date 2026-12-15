import { spawnSync } from 'node:child_process';
import { lstatSync, readlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, sep } from 'node:path';
import type { Isolation, ShutReads } from '../types.js';
import { real } from './scope.js';
import { BWRAP_MODE, SEALED } from './bwrapRun.js';
import { hasProgram, program } from './programs.js';

export const BWRAP_RUNNER = fileURLToPath(new URL('./bwrapRun.ts', import.meta.url));
export const BWRAP_RUNNER_PLACE = dirname(BWRAP_RUNNER);
let runner: string[] = [BWRAP_RUNNER];
export function runnerInBinary() { runner = [BWRAP_MODE]; }
const PROBE_TIMEOUT_MS = 10_000;
const EMPTY_FILE = '/dev/null';
const PASS_THROUGH_ONLY = '0111';
const NAMESPACES = ['--unshare-user', '--unshare-pid', '--unshare-ipc', '--unshare-uts', '--unshare-cgroup-try', '--new-session', '--die-with-parent'];

export interface LinuxConfined { file: string; args: string[] }

const kindOf = (path: string): 'dir' | 'file' | null => {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return null;
  return stat.isDirectory() ? 'dir' : 'file';
};

function masked(paths: string[]): string[] {
  return paths.map(real).flatMap((path) => {
    const kind = kindOf(path);
    if (kind === 'dir') return ['--perms', PASS_THROUGH_ONLY, '--tmpfs', path, '--remount-ro', path];
    return kind === 'file' ? ['--ro-bind', EMPTY_FILE, path] : [];
  });
}

const bound = (flag: '--ro-bind' | '--bind', paths: string[]): string[] => paths.map(real).filter((path) => kindOf(path)).flatMap((path) => [flag, path, path]);

const deepest = (paths: string[]): string[] => [...new Set(paths)].sort((a, b) => a.split(sep).length - b.split(sep).length);
const placed = (flag: '--dir' | '--ro-bind') => (path: string): string[] => {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) return ['--symlink', readlinkSync(path), path];
  if (!stat || real(path) !== path || (flag === '--dir' && !stat.isDirectory())) return [];
  return flag === '--dir' ? [flag, path] : [flag, path, path];
};
const shutFolders = (shut: ShutReads): string[] => deepest(shut.folders).filter((folder) => kindOf(folder) === 'dir');
function opened(shut: ShutReads): string[] {
  const folders = shutFolders(shut);
  return [
    ...folders.flatMap((folder) => ['--tmpfs', folder]),
    ...deepest(shut.passable).filter((path) => !folders.includes(path)).flatMap(placed('--dir')),
    ...deepest(shut.kept).flatMap(placed('--ro-bind')),
  ];
}
const sealed = (shut: ShutReads): string[] => shutFolders(shut).flatMap((folder) => ['--remount-ro', folder]);

const baseOf = (freshProc: boolean): string[] => ['--ro-bind', '/', '/', '--dev', '/dev', ...(freshProc ? ['--proc', '/proc'] : [])];

export function bwrapArgs(isolation: Isolation, network: 'open' | 'local', freshProc = true): string[] {
  return [
    ...baseOf(freshProc),
    ...(isolation.shut ? opened(isolation.shut) : []),
    ...masked(isolation.shut ? isolation.shut.loose : isolation.denyRead),
    ...bound('--ro-bind', isolation.read),
    ...bound('--bind', isolation.write),
    ...bound('--ro-bind', isolation.denyWrite),
    ...(isolation.shut ? sealed(isolation.shut) : []),
    ...NAMESPACES,
    ...(network === 'local' ? ['--unshare-net'] : []),
  ];
}

const runs = (freshProc: boolean): boolean => hasProgram('bwrap') && spawnSync(program('bwrap'), [...baseOf(freshProc), ...NAMESPACES, '--unshare-net', 'true'], { timeout: PROBE_TIMEOUT_MS, stdio: 'ignore' }).status === 0;

export interface BwrapSetup { freshProc: boolean }
let setup: BwrapSetup | null | undefined;
export function bwrapSetup(): BwrapSetup | null {
  if (setup !== undefined) return setup;
  setup = runs(true) ? { freshProc: true } : runs(false) ? { freshProc: false } : null;
  return setup;
}
export const bwrapReady = (): boolean => bwrapSetup() !== null;

export function linuxConfined(command: string, isolation: Isolation, network: 'open' | 'local'): LinuxConfined {
  const sockets = isolation.local.sockets.length ? 'open' : SEALED;
  return { file: program('self'), args: [...runner, 'outer', sockets, command, ...bwrapArgs(isolation, network, bwrapSetup()?.freshProc)] };
}

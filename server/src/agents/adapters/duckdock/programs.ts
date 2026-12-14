import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';

const LOCATED = ['bash', 'sandbox-exec', 'bwrap'] as const;
type Located = typeof LOCATED[number];
export type ProgramName = Located | 'self';

const PLACES: Record<Located, string[]> = {
  bash: ['/bin/bash', '/usr/bin/bash', '/usr/local/bin/bash', '/opt/homebrew/bin/bash'],
  'sandbox-exec': ['/usr/bin/sandbox-exec'],
  bwrap: ['/usr/bin/bwrap', '/usr/local/bin/bwrap', '/bin/bwrap'],
};
const LOOKED_UP_ON_PATH: ReadonlySet<Located> = new Set(['bash', 'bwrap']);

export class UnknownProgram extends Error {}

function runnable(path: string): boolean {
  if (!isAbsolute(path)) return false;
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, constants.X_OK);
    return true;
  } catch { return false; }
}

const onPath = (name: string): string | null => (process.env.PATH ?? '').split(delimiter).filter(isAbsolute).map((folder) => join(folder, name)).find(runnable) ?? null;

const located = (name: Located): string | null => PLACES[name].find(runnable) ?? (LOOKED_UP_ON_PATH.has(name) ? onPath(name) : null);

let known: ReadonlyMap<ProgramName, string> | undefined;
function knownPrograms(): ReadonlyMap<ProgramName, string> {
  if (known) return known;
  const found = new Map<ProgramName, string>();
  for (const name of LOCATED) {
    const file = located(name);
    if (file) found.set(name, file);
  }
  if (runnable(process.execPath)) found.set('self', process.execPath);
  known = found;
  return found;
}

export const hasProgram = (name: ProgramName): boolean => knownPrograms().has(name);

export function program(name: ProgramName): string {
  const file = knownPrograms().get(name);
  if (!file) throw new UnknownProgram(`${name} was not found on this machine, so the command cannot run.`);
  return file;
}

export function allowedProgram(file: string): string {
  for (const path of knownPrograms().values()) if (path === file) return path;
  throw new UnknownProgram(`${file} is not a program the agent's shell may start; only bash, sandbox-exec, bwrap and the server itself are allowed.`);
}

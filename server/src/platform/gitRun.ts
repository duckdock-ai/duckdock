import { join, resolve, sep } from 'node:path';
import { DUCKDOCK_HOME } from './home.js';
import { gitEnv } from './shadow.js';

export const WORKTREES_HOME = join(DUCKDOCK_HOME, 'worktrees');
export const TRIALS_HOME = join(DUCKDOCK_HOME, 'trials');
const TASK_COPIES = [WORKTREES_HOME, TRIALS_HOME];
const NO_HOOKS = ['-c', 'core.hooksPath=/dev/null'];
const inTaskCopy = (cwd: string) => TASK_COPIES.some((folder) => resolve(cwd).startsWith(folder + sep));

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function gitWith(cwd: string, env: Record<string, string>, args: string[]): Promise<string> {
  let child;
  try { child = Bun.spawn(['git', ...(inTaskCopy(cwd) ? NO_HOOKS : []), ...args], { cwd, env: { ...gitEnv(cwd), ...env }, stdout: 'pipe', stderr: 'pipe' }); }
  catch (e) { throw new Error(said(e)); }
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) throw new Error((stderr || `Command failed: git ${args.join(' ')}`).trim());
  return stdout;
}

export const git = (cwd: string, ...args: string[]): Promise<string> => gitWith(cwd, {}, args);

export const DUCKDOCK_IDENTITY = { name: 'DuckDock', email: 'duckdock@localhost' } as const;
export const asDuckDock = { GIT_AUTHOR_NAME: DUCKDOCK_IDENTITY.name, GIT_AUTHOR_EMAIL: DUCKDOCK_IDENTITY.email, GIT_COMMITTER_NAME: DUCKDOCK_IDENTITY.name, GIT_COMMITTER_EMAIL: DUCKDOCK_IDENTITY.email };

const turns = new Map<string, Promise<unknown>>();
export function inTurn<T>(place: string, work: () => Promise<T>): Promise<T> {
  const next = (turns.get(place) ?? Promise.resolve()).then(work, work);
  const settled = next.catch(() => undefined);
  turns.set(place, settled);
  void settled.then(() => { if (turns.get(place) === settled) turns.delete(place); });
  return next;
}

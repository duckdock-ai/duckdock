import { join, resolve, sep } from 'node:path';
import { DUCKDOCK_HOME } from './home.js';
import { gitEnv } from './shadow.js';
import { m } from './i18n.js';
import { ENDED, runBounded } from './shell.js';
import { MINUTE_MS } from './units.js';

export const GIT_TIMEOUT_MS = 300_000;
export const GIT_NETWORK_TIMEOUT_MS = 900_000;
const NETWORK_COMMANDS = new Set(['push', 'fetch', 'pull', 'clone', 'ls-remote']);
const NO_PROMPT = { GIT_TERMINAL_PROMPT: '0' };

export const WORKTREES_HOME = join(DUCKDOCK_HOME, 'worktrees');
export const TRIALS_HOME = join(DUCKDOCK_HOME, 'trials');
const TASK_COPIES = [WORKTREES_HOME, TRIALS_HOME];
const NOTHING_RUNS = ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath='];
const inTaskCopy = (cwd: string) => TASK_COPIES.some((folder) => resolve(cwd).startsWith(folder + sep));

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
const timeoutOf = (args: string[]) => (args.some((arg) => NETWORK_COMMANDS.has(arg)) ? GIT_NETWORK_TIMEOUT_MS : GIT_TIMEOUT_MS);

export async function gitWith(cwd: string, env: Record<string, string>, args: string[]): Promise<string> {
  const timeoutMs = timeoutOf(args);
  let ran;
  try { ran = await runBounded('git', [...(inTaskCopy(cwd) ? NOTHING_RUNS : []), ...args], { cwd, env: { ...gitEnv(cwd), ...NO_PROMPT, ...env }, timeoutMs }); }
  catch (e) { throw new Error(said(e)); }
  if (ran.ended === ENDED.timedOut) throw new Error(m().gitTimedOut(args.join(' '), timeoutMs / MINUTE_MS));
  if (ran.ended === ENDED.stopped) throw new Error(m().gitStopped(args.join(' ')));
  if (ran.code !== 0) throw new Error((ran.stderr || `Command failed: git ${args.join(' ')}`).trim());
  return ran.stdout;
}

export const git = (cwd: string, ...args: string[]): Promise<string> => gitWith(cwd, {}, args);
export const gitPlacing = (cwd: string, env: Record<string, string>, args: string[]): Promise<string> => gitWith(cwd, env, [...NOTHING_RUNS, ...args]);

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

export async function gitBytes(cwd: string, args: string[], input?: string): Promise<Uint8Array> {
  const child = Bun.spawn(['git', ...args], { cwd, env: gitEnv(cwd), stdin: input === undefined ? 'ignore' : new TextEncoder().encode(input), stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([new Response(child.stdout).arrayBuffer(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) throw new Error(err.trim() || `git ${args.join(' ')} failed`);
  return new Uint8Array(out);
}

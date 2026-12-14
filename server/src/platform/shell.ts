import { spawn, type ChildProcess } from 'node:child_process';
import { m } from './i18n.js';
import { stopSignal } from './stopSignal.js';
import { SECOND_MS } from './units.js';

export const MAX_COMMAND_CHARS = 2000;
export const MAX_RUN_NAME_CHARS = 40;
export const SHELL = 'sh';

export interface ShellResult { ok: boolean; output: string }
export interface ShellRun { cwd: string; timeoutMs: number; tail: number; env?: Record<string, string>; onlyEnv?: Record<string, string> }
export interface Bounded { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number; signal?: AbortSignal | undefined }
export const ENDED = { exited: 'exited', timedOut: 'timedOut', stopped: 'stopped' } as const;
export type Ending = (typeof ENDED)[keyof typeof ENDED];
export interface Ran { code: number | null; stdout: string; stderr: string; ended: Ending }

function killGroup(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
}

export function runBounded(file: string, args: string[], run: Bounded): Promise<Ran> {
  const signal = run.signal ?? stopSignal();
  if (signal?.aborted) return Promise.resolve({ code: null, stdout: '', stderr: '', ended: ENDED.stopped });
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd: run.cwd, env: run.env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let ended: Ending = ENDED.exited;
    const end = (how: Ending) => { ended = how; killGroup(child); };
    const onStop = () => end(ENDED.stopped);
    const timer = run.timeoutMs > 0 ? setTimeout(() => end(ENDED.timedOut), run.timeoutMs) : undefined;
    signal?.addEventListener('abort', onStop, { once: true });
    const finish = () => { clearTimeout(timer); signal?.removeEventListener('abort', onStop); };
    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); });
    child.on('error', (e) => { finish(); reject(e); });
    child.on('close', (code) => { finish(); resolve({ code, stdout, stderr, ended }); });
  });
}

const endingSaid = (ran: Ran, timeoutMs: number): string => (ran.ended === ENDED.timedOut ? m().processTimedOut(Math.ceil(timeoutMs / SECOND_MS)) : ran.ended === ENDED.stopped ? m().processStopped : '');

export async function runProgram(file: string, args: string[], run: ShellRun): Promise<ShellResult> {
  let ran: Ran;
  try { ran = await runBounded(file, args, { cwd: run.cwd, env: run.onlyEnv ?? { ...process.env, ...run.env }, timeoutMs: run.timeoutMs }); }
  catch (e) { return { ok: false, output: e instanceof Error ? e.message : String(e) }; }
  const output = [`${ran.stdout}${ran.stderr}`.trim().slice(-run.tail), endingSaid(ran, run.timeoutMs)].filter(Boolean).join('\n');
  return { ok: ran.code === 0 && ran.ended === ENDED.exited, output };
}

export const runShell = (command: string, run: ShellRun): Promise<ShellResult> => runProgram(SHELL, ['-c', command], run);

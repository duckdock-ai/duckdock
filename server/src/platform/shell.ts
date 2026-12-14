export const MAX_COMMAND_CHARS = 2000;
export const MAX_RUN_NAME_CHARS = 40;
export const SHELL = 'sh';

export interface ShellResult { ok: boolean; output: string }
export interface ShellRun { cwd: string; timeoutMs: number; tail: number; env?: Record<string, string>; onlyEnv?: Record<string, string> }

export async function runProgram(file: string, args: string[], run: ShellRun): Promise<ShellResult> {
  let child;
  try { child = Bun.spawn([file, ...args], { cwd: run.cwd, env: run.onlyEnv ?? { ...process.env, ...run.env }, stdout: 'pipe', stderr: 'pipe', ...(run.timeoutMs > 0 ? { timeout: run.timeoutMs } : {}) }); }
  catch (e) { return { ok: false, output: e instanceof Error ? e.message : String(e) }; }
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { ok: code === 0, output: `${stdout}${stderr}`.trim().slice(-run.tail) };
}

export const runShell = (command: string, run: ShellRun): Promise<ShellResult> => runProgram(SHELL, ['-c', command], run);

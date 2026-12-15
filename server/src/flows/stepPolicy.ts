import { mkdtempSync, rmSync } from 'node:fs';
import { runProgram, runShell, type ShellResult } from '../platform/shell.js';
import { runTemp } from './policy.js';
import { CHECK_SCRATCH, preparedCommand, type Confinement } from './confinement.js';
import { SandboxMissing } from '../agents/adapters/duckdock/sandbox.js';
import { type Stage } from '../db.js';
import type { RunsAt } from '../agents/adapters/types.js';
import { MINUTE_MS, SECOND_MS } from '../platform/units.js';

export const checkFailedInput = (command: string, output: string) => `DuckDock ran the project check \`${command}\` and it failed. Fix the cause and do not disable the check itself.\n\nOutput:\n${output}`;

export const policyOf = (stage: Stage) => ({
  tries: stage.policy?.tries ?? 1,
  waitMs: (stage.policy?.wait_seconds ?? 0) * SECOND_MS,
  timeoutMs: (stage.policy?.timeout_minutes ?? 0) * MINUTE_MS,
});
export const CHECK_TIMEOUT_MS = 600_000;
const OUTPUT_TAIL = 4000;
interface CheckRun { cwd: string; confinement: Confinement | null; timeoutMs: number; at: RunsAt | undefined; scratch: string }
async function checkIn(command: string, { cwd, confinement, timeoutMs, at, scratch }: CheckRun): Promise<ShellResult> {
  const env = { CI: '1', ...runTemp(scratch) };
  if (!confinement && (!at || at.here)) return runShell(command, { cwd, timeoutMs, tail: OUTPUT_TAIL, env });
  try {
    const how = await preparedCommand(command, { confinement: at?.confines ? null : confinement, scratch, env, filtered: true, at, cwd });
    try { return await runProgram(how.file, how.args, { cwd, timeoutMs, tail: OUTPUT_TAIL, onlyEnv: how.env }); } finally { how.close(); }
  } catch (e) { if (e instanceof SandboxMissing) return { ok: false, output: e.message }; throw e; }
}
export async function runCheck(command: string, cwd: string, confinement: Confinement | null, timeoutMs = CHECK_TIMEOUT_MS, at?: RunsAt): Promise<ShellResult> {
  const scratch = mkdtempSync(`${CHECK_SCRATCH}-`);
  try { return await checkIn(command, { cwd, confinement, timeoutMs, at, scratch }); } finally { rmSync(scratch, { recursive: true, force: true }); }
}

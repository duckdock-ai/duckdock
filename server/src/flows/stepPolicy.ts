import { runProgram, runShell, type ShellResult } from '../platform/shell.js';
import { CHECK_SCRATCH, preparedCommand, type Confinement } from './confinement.js';
import { SandboxMissing } from '../agents/adapters/duckdock/sandbox.js';
import { type Stage } from '../db.js';
import type { Prefix } from '../agents/adapters/types.js';
import { MINUTE_MS, SECOND_MS } from '../platform/units.js';

export const checkFailedInput = (command: string, output: string) => `DuckDock ran the project check \`${command}\` and it failed. Fix the cause and do not disable the check itself.\n\nOutput:\n${output}`;

export const policyOf = (stage: Stage) => ({
  tries: stage.policy?.tries ?? 1,
  waitMs: (stage.policy?.wait_seconds ?? 0) * SECOND_MS,
  timeoutMs: (stage.policy?.timeout_minutes ?? 0) * MINUTE_MS,
});
export const CHECK_TIMEOUT_MS = 600_000;
const OUTPUT_TAIL = 4000;
export async function runCheck(command: string, cwd: string, confinement: Confinement | null, timeoutMs = CHECK_TIMEOUT_MS, prefix?: Prefix): Promise<ShellResult> {
  const env = { CI: '1', DUCKDOCK_HOME: CHECK_SCRATCH };
  if (!confinement && !prefix?.({ interactive: false, env: [], cwd })) return runShell(command, { cwd, timeoutMs, tail: OUTPUT_TAIL, env });
  try {
    const how = await preparedCommand(command, { confinement, scratch: CHECK_SCRATCH, env, filtered: true, prefix, cwd });
    try { return await runProgram(how.file, how.args, { cwd, timeoutMs, tail: OUTPUT_TAIL, onlyEnv: how.env }); } finally { how.close(); }
  } catch (e) { if (e instanceof SandboxMissing) return { ok: false, output: e.message }; throw e; }
}

import { join } from 'node:path';
import { runShell, type ShellResult } from '../platform/shell.js';
import { tmpdir } from 'node:os';
import { type Stage } from '../db.js';
import { MINUTE_MS, SECOND_MS } from '../platform/units.js';

export const checkFailedInput = (command: string, output: string) => `DuckDock ran the project check \`${command}\` and it failed. Fix the cause and do not disable the check itself.\n\nOutput:\n${output}`;

export const policyOf = (stage: Stage) => ({
  tries: stage.policy?.tries ?? 1,
  waitMs: (stage.policy?.wait_seconds ?? 0) * SECOND_MS,
  timeoutMs: (stage.policy?.timeout_minutes ?? 0) * MINUTE_MS,
});
export const CHECK_TIMEOUT_MS = 600_000;
export const CHECK_RETRIES = 2;
const OUTPUT_TAIL = 4000;
export function runCheck(command: string, cwd: string, timeoutMs = CHECK_TIMEOUT_MS): Promise<ShellResult> {
  return runShell(command, { cwd, timeoutMs, tail: OUTPUT_TAIL, env: { CI: '1', DUCKDOCK_HOME: join(tmpdir(), 'duckdock-sandbox-check') } });
}

import { mkdtempSync, rmSync } from 'node:fs';
import { runProgram, runShell, type ShellResult } from '../platform/shell.js';
import { runTemp } from './policy.js';
import { CHECK_SCRATCH, hostAsksOf, preparedCommand, whileChecking, type Confinement } from './confinement.js';
import { stopSignal } from '../platform/stopSignal.js';
import { m } from '../platform/i18n.js';
import { SandboxMissing } from '../agents/adapters/duckdock/sandbox.js';
import { getAsk, type Stage } from '../db.js';
import { holds, type Held } from '../shapes/stepResult.shared.js';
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
export interface CheckResult extends ShellResult { refused: string[]; asks: string[] }
interface CheckRun { cwd: string; confinement: Confinement | null; timeoutMs: number; at: RunsAt | undefined; scratch: string; signal: AbortSignal | undefined }
interface Checked extends ShellResult { refused: string[] }
async function checkIn(command: string, { cwd, confinement, timeoutMs, at, scratch, signal }: CheckRun): Promise<Checked> {
  const env = { CI: '1', ...runTemp(scratch) };
  if (!confinement && (!at || at.here)) return { ...(await runShell(command, { cwd, timeoutMs, tail: OUTPUT_TAIL, env, signal })), refused: [] };
  try {
    const how = await preparedCommand(command, { confinement: at?.confines ? null : confinement, scratch, env, filtered: true, at, cwd });
    try { return { ...(await runProgram(how.file, how.args, { cwd, timeoutMs, tail: OUTPUT_TAIL, onlyEnv: how.env, signal })), refused: how.refused() }; } finally { how.close(); }
  } catch (e) { if (e instanceof SandboxMissing) return { ok: false, output: e.message, refused: [] }; throw e; }
}
const eitherStop = (parked: AbortSignal | undefined): AbortSignal | undefined => {
  const stop = stopSignal();
  return stop && parked ? AbortSignal.any([stop, parked]) : stop ?? parked;
};
export async function runCheck(command: string, cwd: string, confinement: Confinement | null, timeoutMs = CHECK_TIMEOUT_MS, at?: RunsAt): Promise<CheckResult> {
  const scratch = mkdtempSync(`${CHECK_SCRATCH}-`);
  const parking = whileChecking(confinement?.taskId);
  try {
    const ran = await checkIn(command, { cwd, confinement, timeoutMs, at, scratch, signal: eitherStop(parking.signal) });
    const asks = ran.ok ? [] : hostAsksOf(confinement?.taskId);
    const output = ran.refused.length && !ran.ok ? `${ran.output}\n${m().hostsRefusedLine(ran.refused)}` : ran.output;
    return { ...ran, output, asks };
  } finally { parking.end(); rmSync(scratch, { recursive: true, force: true }); }
}

export function heldForHosts(result: CheckResult, doing: string): Held | null {
  if (result.ok) return null;
  if (result.asks.length) return holds(m().stepHostsAsked(doing, result.asks.flatMap((id) => getAsk(id)?.subject ?? [])), true, result.asks);
  return result.refused.length ? holds(m().stepHostsRefused(doing, result.refused, result.output)) : null;
}

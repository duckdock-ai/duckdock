import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { evalTrialsOf, keepEvalTrial, setEvalRun, type EvalRun } from '../db.js';
import { announce } from '../platform/bus.js';
import { runBounded } from '../platform/shell.js';
import { readJson } from '../platform/stored.js';
import { differs } from './stats.shared.js';
import { CASE_SUITE, CASES_ENV, DUCKDOCK_ROOT, evalsHome, type StoredCase } from './evalPrograms.js';

const ORCHESTRATOR = join(DUCKDOCK_ROOT, 'evals', 'src', 'orchestrator.ts');
const CONNECTION_ENV = 'EVAL_CONNECTION';
const CONNECTION_SECRET_ENV = 'EVAL_CONNECTION_SECRET';
const RUNTIME = 'connection';
const CASE_TIMEOUT_MS = 7_200_000;
const PARALLEL_CELLS = 2;
export const EXTRA_TRIALS = 3;
const RECORD = /^(.+?)__.+?__(.+?)__rep(\d+)\.json$/;
const NOTES_KEPT = 12;

export interface Arm { name: string; seed: unknown }
export const runChanged = (run: EvalRun | undefined): void => { if (run) announce({ type: 'improve', project_id: run.project_id }); };
export interface ConnectionSpec { name: string; runtime: string; auth: string; provider: string; base_url: string; models: string; agent_runtime: string }
export interface RunPlan { run: EvalRun; cases: StoredCase[]; arms: Arm[]; connection: ConnectionSpec; secret: string; model: string; budget: number; onEnd: (run: EvalRun) => Promise<void> }

const recordShape = z.object({ arm: z.string(), task: z.string(), rep: z.number(), score: z.number(), outcome: z.string(), weighted: z.number(), wall_s: z.number(), error: z.string().nullable(), notes: z.array(z.string()) });

const stoppers = new Map<string, AbortController>();
export const runningEvalRuns = (): string[] => [...stoppers.keys()];
export const stopEvalRun = (id: string): boolean => { const stopper = stoppers.get(id); stopper?.abort(); return !!stopper; };

export const folderOf = (run: EvalRun) => evalsHome('runs', run.id);
export const transcriptOf = (run: EvalRun, file: string): string => join(folderOf(run), `${file}.transcript.json`);

export function ingest(run: EvalRun): number {
  const folder = folderOf(run);
  for (const file of readdirSync(folder)) {
    const named = RECORD.exec(file);
    if (!named || file.endsWith('.transcript.json')) continue;
    const record = readJson(readFileSync(join(folder, file), 'utf8'), recordShape.nullable(), null);
    if (!record) continue;
    keepEvalTrial({
      run_id: run.id, case_id: record.task, arm: record.arm, rep: record.rep, score: record.score, outcome: record.outcome, weighted: Math.round(record.weighted), wall_s: record.wall_s,
      error: record.error ?? '', notes: JSON.stringify(record.notes.slice(0, NOTES_KEPT)), record: file,
    });
  }
  const spent = evalTrialsOf(run.id).reduce((sum, trial) => sum + trial.weighted, 0);
  setEvalRun(run.id, { spent });
  return spent;
}

function preparedFolder(plan: RunPlan): Record<string, string> {
  const folder = folderOf(plan.run);
  writeFileSync(join(folder, 'cases.json'), JSON.stringify(plan.cases));
  writeFileSync(join(folder, 'connection.json'), JSON.stringify(plan.connection));
  for (const arm of plan.arms) if (arm.seed) writeFileSync(join(folder, `${arm.name}.seed.json`), JSON.stringify(arm.seed));
  return { ...process.env, [CASES_ENV]: join(folder, 'cases.json'), [CONNECTION_ENV]: join(folder, 'connection.json'), [CONNECTION_SECRET_ENV]: plan.secret };
}

function orchestratorArgs(plan: RunPlan, caseId: string, trials: number): string[] {
  const folder = folderOf(plan.run);
  const seeded = plan.arms.filter((arm) => arm.seed).map((arm) => `${arm.name}=${join(folder, `${arm.name}.seed.json`)}`);
  return [
    ORCHESTRATOR, `--arms=${plan.arms.map((arm) => `${arm.name}=${DUCKDOCK_ROOT}`).join(',')}`, `--runtimes=${RUNTIME}`, `--suite=${CASE_SUITE}`, `--tasks=${caseId}`,
    `--reps=${trials}`, `--parallel=${PARALLEL_CELLS}`, `--out=${folder}`, ...(plan.model ? [`--model=${plan.model}`] : []), ...(seeded.length ? [`--seed=${seeded.join(',')}`] : []),
  ];
}

const scoresOf = (runId: string, caseId: string, arm: string) => evalTrialsOf(runId).filter((trial) => trial.case_id === caseId && trial.arm === arm && trial.outcome !== 'infra').map((trial) => trial.score);
const armsDiffer = (plan: RunPlan, caseId: string) => plan.arms.length > 1 && plan.arms.slice(1).some((arm) => differs(scoresOf(plan.run.id, caseId, plan.arms[0]?.name ?? ''), scoresOf(plan.run.id, caseId, arm.name)));

async function pass(plan: RunPlan, env: Record<string, string>, work: { caseIds: string[]; trials: number; signal: AbortSignal }): Promise<boolean> {
  for (const caseId of work.caseIds) {
    if (work.signal.aborted) return false;
    if (ingest(plan.run) >= plan.budget) { setEvalRun(plan.run.id, { budget_hit: 1 }); return false; }
    await runBounded(process.execPath, orchestratorArgs(plan, caseId, work.trials), { cwd: DUCKDOCK_ROOT, env, timeoutMs: CASE_TIMEOUT_MS, signal: work.signal });
    ingest(plan.run);
  }
  return true;
}

export async function runEval(plan: RunPlan): Promise<void> {
  const stopper = new AbortController();
  stoppers.set(plan.run.id, stopper);
  try {
    const env = preparedFolder(plan);
    const whole = await pass(plan, env, { caseIds: plan.cases.map((one) => one.id), trials: 1, signal: stopper.signal });
    const contested = plan.cases.map((one) => one.id).filter((id) => armsDiffer(plan, id));
    if (whole && contested.length) await pass(plan, env, { caseIds: contested, trials: EXTRA_TRIALS, signal: stopper.signal });
    ingest(plan.run);
    const ended = setEvalRun(plan.run.id, { state: stopper.signal.aborted ? 'stopped' : 'done', ended: Date.now() });
    runChanged(ended);
    if (ended && !stopper.signal.aborted) await plan.onEnd(ended);
  } catch (failure) {
    runChanged(setEvalRun(plan.run.id, { state: 'failed', note: failure instanceof Error ? failure.message : String(failure), ended: Date.now() }));
  } finally { stoppers.delete(plan.run.id); }
}


import { z } from 'zod';
import { addEvalRun, evalCasesOf, evalRunsIn, evalRunsOf, evalTrialsOf, getConnection, getEvalRun, listConnections, setEvalRun, type Connection, type EvalCase, type EvalRun, type Project } from '../db.js';
import { open, TASK_RUNTIME_ORDER } from '../agents/connections.js';
import { catalogPrice, dollarsOf, servedHere, weighedOf, weightedOfDollars } from '../agents/prices.js';
import { modelIds } from '../agents/providers.shared.js';
import { actorName, CommandError, define, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { listOf, readJson } from '../platform/stored.js';
import { caseArchive } from './caseArchive.js';
import { evalProject } from './evalCommands.js';
import { storedCase } from './evalPrograms.js';
import { reasonOf, resultsOf, transcriptFor } from './runResults.js';
import { EXTRA_TRIALS, runChanged, runEval, runningEvalRuns, stopEvalRun, type Arm, type ConnectionSpec } from './evalRun.js';

const NOW_ARM = 'now';
const armShape = z.object({ name: z.string(), seed: z.unknown() });

export interface Asked { project: Project; caseIds?: string[] | undefined; connectionId?: string | undefined; model?: string | undefined; budgetDollars?: number | undefined; arms: Arm[]; improvementId: string | null; actor: Actor; onEnd?: (run: EvalRun) => Promise<void> }

function readyCases(project: Project, caseIds: string[] | undefined): EvalCase[] {
  const ready = evalCasesOf(project.id).filter((row) => row.state === 'ready' && (!caseIds || caseIds.includes(row.id)));
  if (!ready.length) throw new CommandError('conflict', m().evals.noReadyExamples);
  return ready;
}

function connectionOf(id: string | undefined): Connection {
  const chosen = id ? getConnection(id) : listConnections().find((one) => one.ok);
  if (!chosen?.ok) throw new CommandError('conflict', m().evals.connectionMissing);
  return chosen;
}

const modelOf = (connection: Connection, given: string | undefined): string => given ?? modelIds(connection.models)[0] ?? '';

export interface Estimate { cases: number; arms: number; weighted: number; dollars: number | null; budget_weighted: number; budget_dollars: number | null; connection_id: string; model: string }
export function estimateOf(asked: Omit<Asked, 'actor' | 'improvementId'>): Estimate {
  const cases = readyCases(asked.project, asked.caseIds);
  const connection = connectionOf(asked.connectionId);
  const model = modelOf(connection, asked.model);
  const free = servedHere(connection);
  const priced = free || catalogPrice(model) !== null;
  const weighted = cases.reduce((sum, row) => sum + weighedOf(model, row, free), 0) * asked.arms.length;
  const budget = asked.budgetDollars !== undefined ? weightedOfDollars(asked.budgetDollars) : weighted * EXTRA_TRIALS;
  return { cases: cases.length, arms: asked.arms.length, weighted, dollars: priced ? dollarsOf(weighted) : null, budget_weighted: budget, budget_dollars: priced ? dollarsOf(budget) : null, connection_id: connection.id, model };
}

const specOf = (connection: Connection): ConnectionSpec => ({ name: connection.name, runtime: connection.runtime, auth: connection.auth, provider: connection.provider, base_url: connection.base_url, models: connection.models, agent_runtime: TASK_RUNTIME_ORDER(connection)[0] ?? connection.runtime });

export async function startEvalRun(asked: Asked): Promise<EvalRun> {
  if (evalRunsOf(asked.project.id).some((run) => run.state === 'running')) throw new CommandError('conflict', m().evals.runBusy);
  const estimate = estimateOf(asked);
  const cases = readyCases(asked.project, asked.caseIds);
  const connection = connectionOf(estimate.connection_id);
  const stored = await Promise.all(cases.map(async (row) => storedCase(row, asked.project, await caseArchive(row))));
  const run = addEvalRun({
    project_id: asked.project.id, improvement_id: asked.improvementId, arms: JSON.stringify(asked.arms), case_ids: JSON.stringify(cases.map((row) => row.id)), connection_id: connection.id,
    model: estimate.model, estimate: estimate.weighted, budget: estimate.budget_weighted, started_by: actorName(asked.actor),
  });
  runChanged(run);
  void runEval({ run, cases: stored, arms: asked.arms, connection: specOf(connection), secret: connection.secret ? open(connection.secret) : '', model: estimate.model, budget: run.budget, onEnd: asked.onEnd ?? (async () => undefined) });
  return run;
}

export const runArms = (run: EvalRun): Arm[] => readJson(run.arms, listOf(armShape), []).map((arm) => ({ name: arm.name, seed: arm.seed }));
export function shownRun(run: EvalRun) {
  const arms = runArms(run).map((arm) => arm.name);
  const caseIds = readJson(run.case_ids, listOf(z.string()), []);
  const { compared, shares, not_run } = resultsOf(run, arms, caseIds);
  return { ...run, arms, case_ids: caseIds, trials: evalTrialsOf(run.id).length, answer: { compared, shares, not_run }, dollars: catalogPrice(run.model) ? { estimate: dollarsOf(run.estimate), budget: dollarsOf(run.budget), spent: dollarsOf(run.spent) } : null };
}
const runReach = (id: string, actor: Actor): EvalRun => {
  const run = getEvalRun(id);
  if (!run) throw new CommandError('not_found', m().evals.runMissing);
  evalProject(actor, run.project_id);
  return run;
};

export function recoverEvalRuns(): void {
  const live = new Set(runningEvalRuns());
  for (const run of evalRunsIn('running')) if (!live.has(run.id)) runChanged(setEvalRun(run.id, { state: 'stopped', note: m().evals.runInterrupted, ended: Date.now() }));
}

const runInput = {
  project_id: z.string(),
  case_ids: z.array(z.string()).optional().describe('Ids of the examples to use; all ready examples of the project when not given'),
  connection_id: z.string().optional().describe('The model connection the examples run on: Ollama, a cheap API model or the person\'s own Claude Code login. The first working connection when not given'),
  model: z.string().optional().describe('The model id; the first model of the connection when not given'),
};

export const evalEstimate = define({
  name: 'eval.estimate',
  effect: 'read',
  description: 'What checking the work on the saved examples would cost, before starting it: how many examples, the estimated weighted tokens and dollars (from what each example\'s task spent, priced at the chosen model; dollars are null when the model has no known price), and the budget cap a check uses unless another is given. Tell the person the price in one line before running eval.run.',
  input: z.object(runInput),
  run: ({ project_id, case_ids, connection_id, model }, actor) => estimateOf({ project: evalProject(actor, project_id), caseIds: case_ids, connectionId: connection_id, model, arms: [{ name: NOW_ARM, seed: null }] }),
});

export const evalRun = define({
  name: 'eval.run',
  lead: 'ask',
  effect: 'write',
  description: 'Check how the work goes now on the saved examples: each example is replayed in its own isolated DuckDock from the commit its task started from, with the project\'s pipelines, agents and knowledge as they were then, on the chosen connection, and graded by its checks. One trial per example; it stops starting new examples when the budget is reached. Runs in the background; eval.run_list shows it. Name the price from eval.estimate first. Speak of examples, not cases.',
  input: z.object({ ...runInput, budget_dollars: z.number().positive().optional().describe('Stop starting examples once this is spent; three times the estimate when not given') }),
  run: async ({ project_id, case_ids, connection_id, model, budget_dollars }, actor) => shownRun(await startEvalRun({ project: evalProject(actor, project_id), caseIds: case_ids, connectionId: connection_id, model, budgetDollars: budget_dollars, arms: [{ name: NOW_ARM, seed: null }], improvementId: null, actor })),
});

export const evalRunList = define({
  name: 'eval.run_list',
  effect: 'read',
  description: 'The checks on saved examples of a project, newest first: state (running, done, stopped, failed), the connection and model, the estimate, the budget and what was spent in weighted tokens, whether the budget stopped it, and how many trials finished.',
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }, actor) => evalRunsOf(evalProject(actor, project_id).id).map(shownRun),
});

export const evalRunStop = define({
  name: 'eval.run_stop',
  effect: 'write',
  description: 'Stop a running check on the examples. Trials already finished are kept; examples not run are shown as not run.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => { const run = runReach(id, actor); stopEvalRun(run.id); return { ok: true }; },
});

export const evalResults = define({
  name: 'eval.results',
  effect: 'read',
  description: 'The results of a check on saved examples: per example and per side (now, or before and after a proposed change) every trial with pass or fail and the reason; the share of examples that pass on each side with its 95% interval; and, with two sides, the verdict (better, same, worse or unclear) with the interval of the difference and, when unclear, about how many more examples are needed. Examples whose sides differ come first. Answer the person in one line from the verdict, in words, not numbers alone.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => { const run = runReach(id, actor); const shown = shownRun(run); return { ...resultsOf(run, shown.arms, shown.case_ids), run: shown }; },
});

export const evalTrial = define({
  name: 'eval.trial',
  effect: 'read',
  description: 'What happened in one trial of a check: the grader\'s pass or fail with the reasons, and the feed of the task in its isolated DuckDock (what the agents said and did).',
  input: z.object({ run_id: z.string(), case_id: z.string(), arm: z.string(), rep: z.number().int() }),
  run: ({ run_id, case_id, arm, rep }, actor) => {
    const run = runReach(run_id, actor);
    const trial = evalTrialsOf(run.id).find((one) => one.case_id === case_id && one.arm === arm && one.rep === rep);
    if (!trial) throw new CommandError('not_found', m().evals.runMissing);
    return { reasons: readJson(trial.notes, listOf(z.string()), []).map(reasonOf), error: trial.error, outcome: trial.outcome, ...transcriptFor(run, trial) };
  },
});

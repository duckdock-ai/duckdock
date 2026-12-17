import { z } from 'zod';
import { evalCasesOf, getAgent, getImprovement, getPipeline, type EvalCase, type EvalRun } from '../db.js';
import { improvementEvalSeed, improvementJudge, shownImprovement } from '../improve/improvements.js';
import { CommandError, define, personOf, run, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { evalProject } from './evalCommands.js';
import { resultsOf } from './runResults.js';
import { estimateOf, runArms, shownRun, startEvalRun } from './runCommands.js';
import type { Arm } from './evalRun.js';

const BEFORE = 'before';
const AFTER = 'after';
const PERCENT = 100;

function touchedIds(value: unknown, found: { pipelines: Set<string>; agents: Set<string> }): void {
  if (Array.isArray(value)) { for (const one of value) touchedIds(one, found); return; }
  if (value && typeof value === 'object') { for (const one of Object.values(value)) touchedIds(one, found); return; }
  if (typeof value !== 'string') return;
  if (getPipeline(value)) found.pipelines.add(value);
  if (getAgent(value)) found.agents.add(value);
}

const usesAgent = (row: EvalCase, agents: Set<string>): boolean => (row.agent_id !== null && agents.has(row.agent_id)) || (getPipeline(row.pipeline_id ?? '')?.stages.some((stage) => agents.has(stage.agent_id)) ?? false);

function tiedCases(projectId: string, change: unknown): string[] {
  const found = { pipelines: new Set<string>(), agents: new Set<string>() };
  touchedIds(change, found);
  return evalCasesOf(projectId).filter((row) => row.state === 'ready' && ((row.pipeline_id !== null && found.pipelines.has(row.pipeline_id)) || usesAgent(row, found.agents))).map((row) => row.id);
}

function proposalOf(id: string, actor: Actor) {
  const row = getImprovement(id);
  if (!row) throw new CommandError('not_found', m().improvementMissing);
  const project = evalProject(actor, row.project_id);
  const shown = shownImprovement(row);
  const caseIds = tiedCases(project.id, shown.change.map((one) => one.input));
  if (!caseIds.length) throw new CommandError('conflict', m().evals.noTiedExamples);
  return { row: shown, project, caseIds };
}

const armsFor = (id: string): Arm[] => [{ name: BEFORE, seed: null }, { name: AFTER, seed: run(improvementEvalSeed, { id }, { kind: 'operator' }) }];

export const judgeAfter = (improvementId: string, actor: Actor) => async (ended: EvalRun): Promise<void> => {
  const shown = shownRun(ended);
  const results = resultsOf(ended, runArms(ended).map((arm) => arm.name), shown.case_ids);
  const compared = results.compared;
  const before = results.shares[BEFORE];
  const after = results.shares[AFTER];
  const proposal = getImprovement(improvementId);
  const judgeable = proposal && proposal.eval !== 'none' && (proposal.status === 'open' || proposal.status === 'failed');
  if (!judgeable || !compared || !before || !after || compared.verdict === 'unclear') return;
  const note = m().evals.judged(Math.round(after.passed), Math.round(before.passed), after.of, Math.round(compared.low * PERCENT), Math.round(compared.high * PERCENT));
  await run(improvementJudge, { id: improvementId, verdict: compared.verdict, note }, { kind: 'operator', person: personOf(actor) });
};

const checkInput = {
  id: z.string().describe('The id of the proposed improvement'),
  connection_id: z.string().optional().describe('The model connection the examples run on; the first working connection when not given'),
  model: z.string().optional().describe('The model id; the first model of the connection when not given'),
};

export const improvementCheckEstimate = define({
  name: 'improvement.check_estimate',
  effect: 'read',
  description: 'What checking a proposed improvement on the saved examples would cost, before starting it: the examples tied to the pipelines and agents the proposal changes, each replayed before and after the change, priced from what their tasks spent at the chosen model. Say it to the person in one line, for example "Check on your 8 examples? About $0.30", and start improvement.check only when they agree.',
  input: z.object(checkInput),
  run: ({ id, connection_id, model }, actor) => { const { project, caseIds } = proposalOf(id, actor); return estimateOf({ project, caseIds, connectionId: connection_id, model, arms: [{ name: BEFORE, seed: null }, { name: AFTER, seed: null }] }); },
});

export const improvementCheck = define({
  name: 'improvement.check',
  lead: 'ask',
  effect: 'write',
  description: 'Check a proposed improvement on the saved examples: the examples tied to the pipelines and agents it changes are replayed as they are now and with the change applied, one trial each and more only where the two differ, until the budget. When the answer is clear DuckDock records it on the proposal itself (better, same or worse, with the numbers); when it is not clear yet the check says about how many more examples are needed. Runs in the background; eval.results gives the answer. Name the price from improvement.check_estimate first.',
  input: z.object({ ...checkInput, budget_dollars: z.number().positive().optional() }),
  run: async ({ id, connection_id, model, budget_dollars }, actor) => {
    const { project, caseIds } = proposalOf(id, actor);
    return shownRun(await startEvalRun({ project, caseIds, connectionId: connection_id, model, budgetDollars: budget_dollars, arms: armsFor(id), improvementId: id, actor, onEnd: judgeAfter(id, actor) }));
  },
});

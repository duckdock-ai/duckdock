import { decisionsOfTask, failedChecksOf, getPipeline, getProject, getTask, runRowsOf, stepsOfTask, tasksTouchedSince, type Decision, type RunRow, type ScoredStep, type Task, type Window } from '../db.js';
import { announce, when } from '../platform/lifecycle.js';
import { DAY_MS, HOUR_MS } from '../platform/units.js';
import { groupsOf, sumOf, type RunFacts, type ScoreOutcome, type TaskScore } from '../shapes/score.shared.js';

const HUMAN = 'human';
const RETURNED = 'changes';
const FAILED_OUTCOMES = ['fail', 'conflict'];
const ACCEPTING: readonly string[] = ['accepted', 'overridden', 'auto_accepted'];
const WORK_KIND = 'work';
const DROPPED = 'dropped';
const AGENT_DAYS = 30;

const stepFailed = (step: Pick<ScoredStep, 'status' | 'outcome'>): boolean => step.status === 'failed' || FAILED_OUTCOMES.includes(step.outcome ?? '');
const agentReturns = (steps: ScoredStep[]): number => steps.filter((s) => s.outcome === RETURNED && s.performer !== HUMAN).length;

interface Ending { outcome: ScoreOutcome | 'accepted'; at: number; overridden: boolean }
function endingOf(task: Task, decided: Decision[], steps: ScoredStep[]): Ending | null {
  const last = decided[0];
  const lastStep = steps.at(-1);
  const stepAt = lastStep?.ended ?? task.updated;
  if (last?.kind === DROPPED) return null;
  if (last?.kind === 'undone') return { outcome: 'undone', at: last.ts, overridden: false };
  if (task.status === 'blocked' && lastStep && stepFailed(lastStep)) return { outcome: 'failed', at: stepAt, overridden: false };
  if (last && ACCEPTING.includes(last.kind)) return { outcome: 'accepted', at: last.ts, overridden: last.kind === 'overridden' };
  if (last?.kind === 'returned' && task.status !== 'done') return { outcome: 'returned', at: last.ts, overridden: false };
  if (task.status === 'done') return { outcome: 'accepted', at: stepAt, overridden: false };
  return null;
}

function workOf(rows: RunRow[]): RunRow | undefined {
  return rows.filter((r) => r.kind === WORK_KIND).at(-1) ?? rows.at(-1);
}

export function taskScore(task: Task): TaskScore | null {
  const decided = decisionsOfTask(task.id);
  const steps = stepsOfTask(task.id);
  const ending = endingOf(task, decided, steps);
  if (!ending) return null;
  const returns = decided.filter((d) => d.kind === 'returned').length + agentReturns(steps);
  const outcome = ending.outcome === 'accepted' ? (returns ? 'after_returns' : 'first_time') : ending.outcome;
  const rows = runRowsOf(task.id);
  const work = workOf(rows);
  return {
    task_id: task.id, project_id: task.project_id, title: task.title,
    outcome, returns, overridden: ending.overridden, landed: task.delivered !== '',
    checks_failed: failedChecksOf(task.id), holds: task.hold_repeats,
    weighted: rows.reduce((sum, r) => sum + r.weighted, 0), hours: Math.max(0, ending.at - task.created) / HOUR_MS, at: ending.at,
    agent: work?.agent_name ?? '', pipeline: steps.at(-1)?.flow_name ?? getPipeline(task.pipeline_id ?? '')?.name ?? '', model: work?.model ?? '',
  };
}

export interface ScoreFilter { projectId?: string; agent?: string }
export function scoresWithin(w: Window, filter: ScoreFilter = {}): TaskScore[] {
  return tasksTouchedSince(w.since, filter.projectId).flatMap((id) => {
    const task = getTask(id);
    const score = task && taskScore(task);
    if (!score || score.at < w.since || score.at >= w.until) return [];
    return filter.agent === undefined || score.agent === filter.agent ? [score] : [];
  });
}

export const scoreBy = (scores: TaskScore[]) => ({
  agents: groupsOf(scores, (s) => s.agent),
  pipelines: groupsOf(scores, (s) => s.pipeline),
  models: groupsOf(scores, (s) => s.model),
});
export const scoreByProject = (scores: TaskScore[]) => groupsOf(scores, (s) => getProject(s.project_id)?.name ?? s.project_id);

export function runFacts(steps: { status: string; outcome: string | null; performer: string; weighted: number }[], run: { started: number; ended: number | null }): RunFacts {
  return {
    steps: steps.length,
    returns: steps.filter((s) => s.outcome === RETURNED).length,
    failed: steps.filter(stepFailed).length,
    weighted: steps.reduce((sum, s) => sum + s.weighted, 0),
    ms: run.ended === null ? null : run.ended - run.started,
  };
}

function agentFirstTime(score: TaskScore, now: number): number {
  const recent = scoresWithin({ since: now - AGENT_DAYS * DAY_MS, until: now + 1 }, { projectId: score.project_id, agent: score.agent });
  return sumOf(recent).first_time_share ?? 0;
}

function scored(taskId: string): void {
  const task = getTask(taskId);
  const score = task && taskScore(task);
  if (!score) return;
  announce('taskScored', { taskId, outcome: score.outcome, returns: score.returns, cost: score.weighted, agent: score.agent, agent_first_time: agentFirstTime(score, Date.now()) });
}

const ENDS_A_TASK: readonly string[] = ['accepted', 'overridden', 'auto_accepted', 'returned', 'undone'];
when('decisionMade', ({ taskId, kind }) => { if (ENDS_A_TASK.includes(kind)) scored(taskId); });
when('taskFailed', ({ taskId }) => scored(taskId));
when('taskMoved', ({ taskId, to }) => { if (to === 'done' && !decisionsOfTask(taskId).length) scored(taskId); });

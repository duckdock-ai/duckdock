import { changePull, pullsOfTask, type PullRequestRow, type ServiceConnection, type Stage, type Task } from '../db.js';
import { checksFailedInput } from '../flows/hosting.js';
import { git } from '../platform/gitRun.js';
import { HTTP } from '../platform/http.js';
import { m } from '../platform/i18n.js';
import { isLive, type CheckState as PullChecks } from '../shapes/pulls.shared.js';
import { ends, holds, isHeld, waits, type Held, type StepResult } from '../shapes/stepResult.shared.js';
import { readPull } from './github.js';
import { ChecksUnread, allCheckRuns, allStatuses, checksVerdict, requiredChecks, type ChecksVerdict, type SeenCheck } from './githubChecks.js';
import { actingConnection, asHostConnection } from './repos.js';
import { hostingTiming } from './timing.js';

export const CHECKS_SCOPES = ['required', 'all'] as const;
export const WITHOUT_RULES = ['all', 'hold'] as const;
const MINUTE_MS = 60_000;
const SHORT_SHA = 7;
const NO_ACCESS = [HTTP.unauthorized, HTTP.forbidden, HTTP.notFound];

const listed = (checks: SeenCheck[]) => checks.map((one) => `${one.state}  ${one.name}  ${one.link}`.trim()).join('\n');
const named = (checks: SeenCheck[]) => checks.map((one) => one.name).join(', ');
const waitingFor = (checks: SeenCheck[]) => checks.filter((one) => one.state !== 'passed').map((one) => m().checkWaiting(one.name, one.state === 'missing')).join(', ');

function noteChecks(pull: PullRequestRow, verdict: ChecksVerdict): void {
  const all = [...verdict.required, ...verdict.optional];
  const counts = { passed: all.filter((one) => one.state === 'passed').length, failed: all.filter((one) => one.state === 'failed').length, running: all.filter((one) => one.state === 'running').length, skipped: 0, required_passed: verdict.required.filter((one) => one.state === 'passed').length, required_total: verdict.required.length };
  const checks: PullChecks = verdict.kind === 'fail' ? 'failing' : verdict.kind === 'pass' ? 'passing' : 'pending';
  changePull(pull.id, { checks, checks_counts: JSON.stringify(counts) });
}

function settled(stage: Stage, verdict: ChecksVerdict, ruled: string): StepResult | null {
  const output = { command: 'GitHub checks', passed: verdict.kind === 'pass', output: listed([...verdict.required, ...verdict.optional]) };
  const optionalFailed = verdict.optional.filter((one) => one.state === 'failed');
  if (verdict.kind === 'fail') {
    const failed = verdict.required.filter((one) => one.state === 'failed');
    return ends('fail', { note: m().checksFailed(stage.name, named(failed)), input: checksFailedInput(failed.map((one) => `${one.name} ${one.link}`.trim()).join('\n')), output });
  }
  if (verdict.kind !== 'pass') return null;
  const note = [ruled, m().checksPassed(stage.name, verdict.required.length), optionalFailed.length ? m().checksOptionalFailed(named(optionalFailed)) : ''].filter(Boolean).join('\n');
  return ends('pass', { note, output });
}

async function headOf(task: Task): Promise<string> {
  return task.worktree ? (await git(task.worktree, 'rev-parse', 'HEAD').catch(() => '')).trim() : '';
}

interface Reading { c: ReturnType<typeof asHostConnection>; pull: PullRequestRow; since: number; withinMs: number }
const timedOut = (stage: Stage, at: Reading, seen: string): StepResult => holds(m().checksTimedOut(stage.name, Math.round(at.withinMs / MINUTE_MS), seen));
const later = (stage: Stage, at: Reading, seen: string): StepResult => (Date.now() - at.since > at.withinMs ? timedOut(stage, at, seen) : waits(Date.now() + hostingTiming().checksPollMs));

async function readChecks(task: Task, stage: Stage, at: Reading): Promise<StepResult> {
  const { c, pull } = at;
  const fresh = (await readPull(c, pull.repo, pull.number)).pull;
  if (!fresh) throw new ChecksUnread(0);
  const made = await headOf(task);
  if (made && fresh.head.sha !== made) return holds(m().checksMoved(fresh.head.sha.slice(0, SHORT_SHA), made.slice(0, SHORT_SHA)));
  const rules = stage.settings?.checks_scope === 'all' ? null : await requiredChecks(c, pull.repo, fresh.base.ref);
  const noRules = rules !== null && rules.source !== 'rules';
  if (noRules && stage.settings?.checks_without_rules === 'hold') return holds(m().checksNoRulesHeld(fresh.base.ref));
  const verdict = checksVerdict(rules?.source === 'rules' ? rules.required : 'all', await allCheckRuns(c, pull.repo, fresh.head.sha), await allStatuses(c, pull.repo, fresh.head.sha));
  noteChecks(pull, verdict);
  const ruled = noRules ? m().checksNoRules(fresh.base.ref) : rules ? m().checksRequiredOf(fresh.base.ref, named(verdict.required)) : '';
  return settled(stage, verdict, ruled) ?? later(stage, at, waitingFor(verdict.required) || listed(verdict.required));
}

export interface LivePull { pull: PullRequestRow; acting: ServiceConnection }
export function livePull(task: Task, stage: Stage): LivePull | Held {
  const pull = pullsOfTask(task.id).find(isLive);
  if (!pull) return holds(m().checksNoPull(stage.name));
  const acting = actingConnection(pull.host, pull.site, task);
  return acting ? { pull, acting } : holds(m().checksNoConnection(stage.name, pull.site));
}

export async function checksStep(task: Task, stage: Stage, since: number, withinMs: number): Promise<StepResult> {
  const live = livePull(task, stage);
  if (isHeld(live)) return live;
  const { pull, acting } = live;
  const at: Reading = { c: asHostConnection(acting), pull, since, withinMs };
  try { return await readChecks(task, stage, at); }
  catch (e) {
    if (e instanceof ChecksUnread && NO_ACCESS.some((status) => status === e.status)) return holds(m().checksNoAccess(acting.name, e.status));
    return later(stage, at, e instanceof Error ? e.message : String(e));
  }
}

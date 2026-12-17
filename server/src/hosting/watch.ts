import { addEvent, changeWatch, getTask, liveWatchOf, pullsOfTask, setTask, startWatch, taskReport, watchOf, watchPending, watchProblems, watchReacted, type PullRequestRow, type PullWatchRow, type Stage, type Task } from '../db.js';
import { routeIfAny } from '../flows/dispatcher.js';
import { addPushGate, pushToPull } from '../flows/hosting.js';
import { git } from '../platform/gitRun.js';
import { m } from '../platform/i18n.js';
import { queueChanged, when } from '../platform/lifecycle.js';
import { PASS } from '../shapes/pipeline.shared.js';
import type { WatchEnd, WatchProblem } from '../shapes/pullWatch.shared.js';
import { isLive } from '../shapes/pulls.shared.js';
import { ends, holds, waits, waitsInPlace, type StepResult } from '../shapes/stepResult.shared.js';
import { STEP } from '../shapes/steps.shared.js';
import { GITHUB, readPull, type HostConnection, type PullRead } from './github.js';
import { replyToThread, rerunJob, resolveThread } from './githubWatch.js';
import { actingConnection, asHostConnection } from './repos.js';
import { CHECKS_POLL_MS } from './checksStep.js';
import { allCheckRuns, allStatuses, checksVerdict } from './githubChecks.js';
import { limitsOf, protectedOf, watchSpan, type WatchLimits } from './watchLimits.js';
import { matchWords, replaceTemplateRules, type TemplateRule } from '../flows/permissionTemplates.js';
import { DUCKDOCK_IDENTITY } from '../platform/gitRun.js';
import { changedFilesSince, conflicting, failedChecks, fetchBase, mergeBase, openThreads, sameAsBase, type Found, type Seen } from './watchRead.js';

export const FIX_OUTCOME = 'fix';
const REACTED_KEPT = 200;
const TRIED_KEPT = 6;
const TRIED_CHARS = 400;
const LOG_CHARS = 6000;
const PROTECTED_KEY = 'files:protected';
const CONFLICT_KEY = 'conflict';

const say = (task: Task, text: string) => addEvent(task.id, 'system', 'dock', text);
export const watchedPull = (task: Pick<Task, 'id'>): PullRequestRow | undefined => { const rows = pullsOfTask(task.id); return rows.find(isLive) ?? rows[0]; };
export const watchStage = (task: Task): Stage | undefined => routeIfAny(task)?.stages.find((one) => one.kind === STEP.watch);
export const watchLimitsOf = (task: Task): WatchLimits => limitsOf(watchStage(task)?.settings ?? {});

function currentWatch(task: Task, pull: PullRequestRow, limits: WatchLimits): PullWatchRow {
  const had = watchOf(task.id);
  if (had && had.ended === null && had.pull_id === pull.id) return had;
  const fresh = beginWatch(task, pull, limits);
  say(task, (limits.untilGreen ? m().watchStartedGreen : m().watchStarted)(pull.number, limits.days));
  return fresh;
}

function ended(task: Task, stage: Stage, why: WatchEnd): StepResult {
  endWatch(task.id, why);
  return ends(PASS, { note: m().watchEnded(stage.name, m().watchEnds[why]) });
}

async function settlePending(task: Task, c: HostConnection, w: PullWatchRow, fresh: PullRead): Promise<void> {
  const pending = watchPending(w);
  if (!pending.length) return;
  for (const answer of pending) {
    const replied = await replyToThread(c, answer.thread, answer.reply);
    const resolve = replied && answer.outcome === 'fixed' && fresh.head.sha !== answer.from_sha;
    const resolved = resolve ? await resolveThread(c, answer.thread) : false;
    say(task, !replied ? m().watchReplyFailed(answer.thread) : resolved ? m().watchResolved(answer.thread) : m().watchReplied(answer.thread));
  }
  changeWatch(task.id, { pending: [] });
}

function noteTried(task: Task, problems: WatchProblem[]): WatchProblem[] {
  const summary = (taskReport(task).work?.summary ?? '').slice(0, TRIED_CHARS);
  return problems.map((one) => (one.fixing ? { ...one, fixing: false, tried: [...one.tried, summary || m().watchTriedNothing].slice(-TRIED_KEPT) } : one));
}

export async function baseConflict(task: Task, pull: PullRequestRow, fresh: PullRead, limits: WatchLimits): Promise<Found | null> {
  const sign = `conflict@${fresh.head.sha}`;
  const merged = await mergeBase(task, pull, limits);
  const found = { key: CONFLICT_KEY, sign, kind: 'conflict' as const, title: pull.base_ref, flaky: '' };
  if (!merged.clean && merged.held.length) return { ...found, detail: merged.held.join('\n'), person: m().watchProtectedReason, files: merged.held };
  if (!merged.clean) return { ...found, detail: merged.files.join('\n'), person: '', files: merged.files };
  const refused = await pushToPull(task, pull);
  if (refused) return { ...found, detail: refused, person: m().watchProtectedReason };
  say(task, m().watchBaseMerged(pull.base_ref));
  return { ...found, detail: '', person: '', settled: m().watchBaseMerged(pull.base_ref) };
}

interface Reacting { problems: WatchProblem[]; fix: Found[]; reacted: string[] }
const recordOf = (problems: WatchProblem[], found: Found): WatchProblem => problems.find((one) => one.key === found.key) ?? { key: found.key, kind: found.kind, title: found.title, pushes: 0, tried: [], handed: '', fixing: false };

async function reactTo(task: Task, seen: Seen, found: Found, at: Reacting): Promise<void> {
  const record = recordOf(at.problems, found);
  at.reacted.push(found.sign);
  const keep = (next: WatchProblem) => { at.problems = [...at.problems.filter((one) => one.key !== next.key), next]; };
  if (found.settled) { keep({ ...record, pushes: record.pushes + 1, tried: [...record.tried, found.settled].slice(-TRIED_KEPT) }); return; }
  if (record.handed) return;
  if (found.person || record.pushes >= seen.limits.pushes) {
    const reason = found.person || m().watchLimitReason(seen.limits.pushes);
    keep({ ...record, handed: reason });
    say(task, m().watchHanded(record.title, reason));
    return;
  }
  if (found.flaky && found.run && (await rerunJob(seen.c, seen.pull.repo, found.run))) {
    keep({ ...record, pushes: record.pushes + 1, tried: [...record.tried, m().watchRerun(found.flaky)].slice(-TRIED_KEPT) });
    say(task, m().watchRerunSaid(found.title, found.flaky));
    return;
  }
  keep({ ...record, pushes: record.pushes + 1, fixing: true });
  at.fix.push(found);
  say(task, m().watchFixSaid(found.title, record.pushes + 1, seen.limits.pushes));
}

function fixInput(fix: Found[], limits: WatchLimits): string {
  const parts = fix.map((one) => {
    if (one.kind === 'check') return m().watchFixCheck(one.title, one.detail.slice(-LOG_CHARS));
    if (one.kind === 'thread') return m().watchFixThread(one.thread ?? '', one.title, one.detail);
    return m().watchFixConflict(one.title, (one.files ?? []).join(', '));
  });
  return [m().watchFixLead(limits.protectedFiles.join(', ')), ...parts].join('\n\n');
}

async function greenNow(seen: Seen, problems: WatchProblem[]): Promise<boolean> {
  if (problems.some((one) => one.handed) || conflicting(seen.fresh)) return false;
  const sha = seen.fresh.head.sha;
  const verdict = checksVerdict('all', await allCheckRuns(seen.c, seen.pull.repo, sha).catch(() => []), await allStatuses(seen.c, seen.pull.repo, sha).catch(() => []));
  return verdict.kind === 'pass';
}

export async function watchStep(task: Task, stage: Stage): Promise<StepResult> {
  const limits = limitsOf(stage.settings ?? {});
  const pull = watchedPull(task);
  if (!pull) return holds(m().watchNoPull(stage.name));
  const w = currentWatch(task, pull, limits);
  if (w.stop) return ended(task, stage, 'stopped');
  if (Date.now() >= w.until) return ended(task, stage, 'time');
  const found = actingConnection(GITHUB, pull.site, task);
  if (!found) return holds(m().watchNoConnection(stage.name));
  const c = asHostConnection(found);
  const fresh = (await readPull(c, pull.repo, pull.number)).pull;
  if (!fresh) return holds(m().watchReadFailed(stage.name, pull.url));
  if (fresh.state === 'closed') return ended(task, stage, fresh.merged_at ? 'merged' : 'closed');
  await settlePending(task, c, w, fresh);
  const seen: Seen = { c, me: found.account, pull, fresh, limits, reacted: watchReacted(w) };
  const checks = await failedChecks(seen);
  const cleared = new Set([...checks.passed, ...(conflicting(fresh) ? [] : [CONFLICT_KEY])]);
  const at: Reacting = { problems: noteTried(task, watchProblems(w)).filter((one) => one.handed || !cleared.has(one.key)), fix: [], reacted: [...seen.reacted] };
  const conflict = conflicting(fresh) && !seen.reacted.includes(`conflict@${fresh.head.sha}`) ? await baseConflict(task, pull, fresh, limits) : null;
  for (const one of [...checks.found, ...(await openThreads(seen)), ...(conflict ? [conflict] : [])]) await reactTo(task, seen, one, at);
  changeWatch(task.id, { problems: at.problems, reacted: at.reacted.slice(-REACTED_KEPT) });
  if (!at.fix.length && limits.untilGreen) return (await greenNow(seen, at.problems)) ? ended(task, stage, 'green') : waitsInPlace(Math.min(w.until, Date.now() + CHECKS_POLL_MS));
  if (!at.fix.length) return waits(w.until);
  setTask(task.id, { loops: 0 }, false);
  return ends(FIX_OUTCOME, { input: fixInput(at.fix, limits), note: m().watchSentFix(stage.name, at.fix.length) });
}

async function protectedPush(task: Task, pull: PullRequestRow): Promise<string | null> {
  const w = liveWatchOf(task.id);
  if (!w || !task.worktree) return null;
  const head = (await git(task.worktree, 'rev-parse', 'HEAD')).trim();
  if (w.allow_sha === head) return null;
  const touched = protectedOf(await changedFilesSince(task, pull.head_sha), watchLimitsOf(task));
  if (!touched.length) return null;
  await fetchBase(task, pull).catch(() => undefined);
  const own: string[] = [];
  for (const file of touched) if (!(await sameAsBase(task, file))) own.push(file);
  if (!own.length) return null;
  const problems = watchProblems(w).filter((one) => one.key !== PROTECTED_KEY);
  changeWatch(task.id, { problems: [...problems, { key: PROTECTED_KEY, kind: 'files', title: own.join(', '), pushes: 0, tried: [], handed: m().watchProtectedReason, fixing: false }] });
  return m().watchProtectedHeld(own.join(', '));
}

function wake(taskId: string): void {
  const task = getTask(taskId);
  if (!task || !liveWatchOf(taskId) || task.status !== 'ready' || !task.wake || task.wake <= Date.now()) return;
  if (routeIfAny(task)?.stages.find((one) => one.id === task.stage_id)?.kind !== STEP.watch) return;
  setTask(taskId, { wake: Date.now() }, false);
  queueChanged();
}
export const wakeWatch = wake;

export const WATCH_TEMPLATE = 'pull_watch';
const WATCH_CATEGORY = 'pull-watch';
const owner = (taskId: string) => ({ scope: 'task' as const, id: taskId });
const refusalRules = (limits: WatchLimits): TemplateRule[] => [
  ...limits.never.map((match): TemplateRule => ({ kind: 'command', pattern: matchWords(match), match, effect: 'deny', place: 'any', category: WATCH_CATEGORY, risk: 'riskWatchNever', remember: false })),
  ...limits.protectedFiles.map((glob): TemplateRule => ({ kind: 'edit', pattern: glob, effect: 'deny', place: 'any', category: WATCH_CATEGORY, risk: 'riskWatchProtected', remember: false })),
];

export function beginWatch(task: Pick<Task, 'id'>, pull: Pick<PullRequestRow, 'id'>, limits: WatchLimits): PullWatchRow {
  const row = startWatch(task.id, pull.id, Date.now() + watchSpan(limits));
  replaceTemplateRules(owner(task.id), WATCH_TEMPLATE, refusalRules(limits), DUCKDOCK_IDENTITY.name);
  return row;
}
function endWatch(taskId: string, why: WatchEnd): void {
  changeWatch(taskId, { ended: Date.now(), ended_why: why });
  replaceTemplateRules(owner(taskId), WATCH_TEMPLATE, [], DUCKDOCK_IDENTITY.name);
}

export function startWatching(): void {
  addPushGate(protectedPush);
  when('pullChanged', ({ taskId }) => wake(taskId));
  when('runOver', ({ taskId, how }) => { if (how !== 'done' && liveWatchOf(taskId)) endWatch(taskId, 'stopped'); });
}

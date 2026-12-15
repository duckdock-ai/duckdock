import { z } from 'zod';
import { BACKGROUND_KINDS, BACKGROUND_LINE, decisionsWithin, eventsOfTasks, getProject, improvementsTouchedWithin, lessonsWithin, stepsEndedWithin, tokensWithin, tokenTimesWithin, type Window } from '../db.js';
import { CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { HOUR_MS } from '../platform/units.js';
import { correctionOf, finishedWithin, isAccept, stuckWithin } from './facts.js';
import type { Finished, Named, Reason, Stuck, Week, WeekDay } from './report.shared.js';
import { scoreBy, scoresWithin } from '../projects/score.js';
import { median, sumOf } from '../shapes/score.shared.js';

const WEEK_DAYS = 7;
const MAX_WEEKS_BACK = 12;
const TOP_REASONS = 5;
const REASON_KEY_CHARS = 80;
const LISTED = 30;
const PERSON_KINDS = ['user', 'comment', 'review'];


function handsFree(finished: Finished[]): number {
  const touched = new Set<string>();
  const doneAt = new Map(finished.map((f) => [f.id, f.at]));
  for (const e of eventsOfTasks(finished.map((f) => f.id), PERSON_KINDS)) {
    if (e.kind === 'review' && (isAccept(e.detail) || !correctionOf(e.detail))) continue;
    if (e.ts <= (doneAt.get(e.task_id) ?? e.ts)) touched.add(e.task_id);
  }
  return finished.filter((f) => !touched.has(f.id)).length;
}

const distinct = (stuck: Stuck[]) => new Set(stuck.map((s) => s.id)).size;
const held = (stuck: Stuck[]) => stuck.filter((s) => s.how !== 'returned');
const onePerTask = (stuck: Stuck[]) => stuck.filter((s, i) => stuck.findIndex((other) => other.id === s.id) === i);
function returns(finished: Finished[], stuck: Stuck[]) {
  const returned = stuck.filter((s) => s.how === 'returned');
  const reviewed = new Set([...finished.map((f) => f.id), ...returned.map((s) => s.id)]).size;
  return { returned: distinct(returned), reviewed, list: returned };
}

function reasonsOf(returned: Stuck[]): Reason[] {
  const by = new Map<string, Reason>();
  for (const s of returned) {
    const key = `${s.by}\u0000${s.why.toLowerCase().slice(0, REASON_KEY_CHARS)}`;
    const r = by.get(key) ?? { reason: s.why, by: s.by, count: 0, tasks: [] };
    by.set(key, r);
    r.count += 1;
    if (!r.tasks.some((t) => t.id === s.id)) r.tasks.push({ id: s.id, title: s.title });
  }
  return [...by.values()].sort((a, b) => b.count - a.count).slice(0, TOP_REASONS);
}

function namedAgainst(now: { name: string; tokens: number }[], before: { name: string; tokens: number }[]): Named[] {
  const by = new Map<string, Named>();
  const add = (name: string, tokens: number, side: 'tokens' | 'before') => { const n = by.get(name) ?? { name, tokens: 0, before: 0 }; by.set(name, n); n[side] += tokens; };
  for (const row of now) add(row.name, row.tokens, 'tokens');
  for (const row of before) add(row.name, row.tokens, 'before');
  return [...by.values()].filter((n) => n.tokens || n.before).sort((a, b) => b.tokens - a.tokens);
}

function daysOf(w: Window, finished: Finished[], stuck: Stuck[], projectId: string): WeekDay[] {
  const days = Array.from({ length: WEEK_DAYS }, (_, i): WeekDay => ({ day: new Date(w.since).setDate(new Date(w.since).getDate() + i), done: 0, stuck: 0, tokens: 0, cached: 0 }));
  const at = (ts: number) => days.findLast((d) => d.day <= ts);
  for (const f of finished) { const d = at(f.at); if (d) d.done += 1; }
  const seen = new Set<string>();
  for (const s of stuck) {
    const d = at(s.at);
    if (!d || seen.has(`${d.day}:${s.id}`)) continue;
    seen.add(`${d.day}:${s.id}`);
    d.stuck += 1;
  }
  for (const r of tokenTimesWithin(w, projectId)) { const d = at(r.started); if (d) { d.tokens += r.tokens; d.cached += r.cached; } }
  return days;
}

const leadHours = (finished: Finished[]) => { const mid = median(finished.map((f) => f.at - f.created)); return mid === null ? null : mid / HOUR_MS; };

export function weekOf(projectId: string, weeksAgo = 0, now = Date.now()): Week {
  const project = getProject(projectId);
  if (!project) throw new CommandError('not_found', m().projectMissing);
  const today = new Date(now).setHours(0, 0, 0, 0);
  const since = new Date(today).setDate(new Date(today).getDate() - (WEEK_DAYS - 1) - weeksAgo * WEEK_DAYS);
  const w = { since, until: new Date(since).setDate(new Date(since).getDate() + WEEK_DAYS) };
  const before = { since: new Date(since).setDate(new Date(since).getDate() - WEEK_DAYS), until: since };
  const finished = finishedWithin(w, projectId);
  const finishedBefore = finishedWithin(before, projectId);
  const stuck = stuckWithin(w, projectId);
  const stuckBefore = stuckWithin(before, projectId);
  const now7 = returns(finished, stuck);
  const then7 = returns(finishedBefore, stuckBefore);
  const role = (win: Window) => tokensWithin(win, projectId).map((r) => ({ name: BACKGROUND_KINDS.some((kind) => kind === r.kind) ? BACKGROUND_LINE : r.kind, tokens: r.tokens }));
  const step = (win: Window) => stepsEndedWithin(win, projectId).map((s) => ({ name: s.name, tokens: s.tokens }));
  const byRole = namedAgainst(role(w), role(before));
  const cached = (win: Window) => tokensWithin(win, projectId).reduce((sum, r) => sum + r.cached, 0);
  const touched = improvementsTouchedWithin(w, projectId);
  const scores = scoresWithin(w, { projectId });
  const inWeek = (at: number | null) => at !== null && at >= w.since && at < w.until;
  return {
    project_id: projectId, project: project.name, since: w.since, until: w.until, days: daysOf(w, finished, held(stuck), projectId),
    done: finished.length, done_before: finishedBefore.length, stuck: distinct(held(stuck)), stuck_before: distinct(held(stuckBefore)),
    lead_hours: leadHours(finished), lead_hours_before: leadHours(finishedBefore),
    hands_free: handsFree(finished), hands_free_before: handsFree(finishedBefore),
    returned: now7.returned, reviewed: now7.reviewed, returned_before: then7.returned, reviewed_before: then7.reviewed, reasons: reasonsOf(now7.list),
    tokens: byRole.reduce((sum, r) => sum + r.tokens, 0), tokens_before: byRole.reduce((sum, r) => sum + r.before, 0), cached: cached(w), cached_before: cached(before), by_role: byRole, by_step: namedAgainst(step(w), step(before)),
    lessons: lessonsWithin(w, projectId), decisions: decisionsWithin(w, projectId),
    improvements: touched, proposed: touched.filter((i) => inWeek(i.created)).length, accepted: touched.filter((i) => i.status === 'accepted' && inWeek(i.decided)).length,
    finished: finished.slice(0, LISTED), stuck_tasks: onePerTask(held(stuck)).slice(0, LISTED),
    score: sumOf(scores), score_before: sumOf(scoresWithin(before, { projectId })), score_by: scoreBy(scores),
  };
}

export const reportWeek = define({
  name: 'report.week',
  effect: 'read',
  description: `How a week of a project went, counted from what DuckDock recorded, against the week before: tasks done and stuck by day; the median hours from a request to its acceptance; how many finished tasks went from the ask to the accept without a person stepping in (no message, comment or return from a person); how many tasks were returned and the top reasons with the tasks; tokens by kind of run (role) and by pipeline step (new input and output; cache reads, billed at about a twentieth, are given apart as cached); lessons (skill changes) and decision pages written; improvements proposed and accepted; the score of the tasks that ended in the week (score, against score_before, and score_by agent, pipeline and model): how many were accepted the first time, accepted after returns, returned, failed or undone, the share accepted the first time in per cent, the average returns, the weighted tokens per accepted task and the median hours. weeks_ago 0 is the last ${WEEK_DAYS} days up to now, 1 the ${WEEK_DAYS} days before, up to ${MAX_WEEKS_BACK}. Use it to answer "how did the week go".`,
  input: z.object({ project_id: z.string(), weeks_ago: z.coerce.number().int().min(0).max(MAX_WEEKS_BACK).default(0) }),
  run: ({ project_id, weeks_ago }) => weekOf(project_id, weeks_ago),
});

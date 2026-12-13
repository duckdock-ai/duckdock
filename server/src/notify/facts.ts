import { z } from 'zod';
import { doneSince, eventsOfTasks, eventsWithin, getProject, noticesWithin, runsDoneOf, stepsEndedWithin, tokensWithin, type Window } from '../db.js';
import { readJson } from '../platform/stored.js';
import type { Finished, ProjectTokens, Stuck, TaskRef } from './report.shared.js';

export const ACCEPTED = 'pass';
const RETURNED = 'changes';
const FAILED_OUTCOMES = ['fail', 'conflict'];
const REASON_CHARS = 280;


const projectName = (id: string) => getProject(id)?.name ?? '';
const verdictOf = (detail: string) => readJson(detail, z.object({ verdict: z.string().optional(), correction: z.string().optional() }), {});
export const isAccept = (detail: string) => verdictOf(detail).verdict === ACCEPTED;
export const correctionOf = (detail: string) => verdictOf(detail).correction ?? '';
const clip = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, REASON_CHARS);

export function finishedWithin(w: Window, projectId?: string): Finished[] {
  const done = doneSince(w.since, projectId);
  const ids = done.map((d) => d.id);
  const ends = new Map(runsDoneOf(ids).map((r) => [r.task_id, r.at]));
  const accepted = new Map<string, number>();
  for (const e of eventsOfTasks(ids, ['review'])) if (isAccept(e.detail)) accepted.set(e.task_id, e.ts);
  return done.flatMap((d) => {
    const at = Math.max(ends.get(d.id) ?? 0, accepted.get(d.id) ?? 0) || d.updated;
    if (at < w.since || at >= w.until) return [];
    return [{ id: d.id, project_id: d.project_id, project: projectName(d.project_id), title: d.title, merged: d.delivered !== '', at, created: d.created, author: d.author }];
  }).sort((a, b) => b.at - a.at);
}

export function stuckWithin(w: Window, projectId?: string): Stuck[] {
  const found: Stuck[] = [];
  const ref = (id: string, project_id: string, title: string): TaskRef => ({ id, project_id, project: projectName(project_id), title });
  for (const e of eventsWithin(w, ['review'], projectId)) {
    const correction = correctionOf(e.detail);
    if (correction) found.push({ ...ref(e.task_id, e.project_id, e.title), how: 'returned', why: clip(correction), at: e.ts, by: e.actor });
  }
  for (const s of stepsEndedWithin(w, projectId)) {
    if (s.outcome === RETURNED) found.push({ ...ref(s.task_id, s.project_id, s.title), how: 'returned', why: clip(s.note), at: s.ended, by: s.name });
    else if (s.status === 'failed' || FAILED_OUTCOMES.includes(s.outcome ?? '')) found.push({ ...ref(s.task_id, s.project_id, s.title), how: 'failed', why: clip(s.note), at: s.ended, by: s.name });
  }
  for (const n of noticesWithin(w, 'stopped', projectId)) if (n.task_id) found.push({ ...ref(n.task_id, n.project_id, n.title), how: 'stopped', why: clip(n.text), at: n.created, by: '' });
  return found.sort((a, b) => b.at - a.at);
}


function addTo(map: Map<string, ProjectTokens>, projectId: string, kind: string, tokens: number, side: 'tokens' | 'before') {
  const p = map.get(projectId) ?? { project_id: projectId, project: projectName(projectId), tokens: 0, before: 0, kinds: [] };
  map.set(projectId, p);
  p[side] += tokens;
  const k = p.kinds.find((one) => one.kind === kind) ?? { kind, tokens: 0, before: 0 };
  if (!p.kinds.includes(k)) p.kinds.push(k);
  k[side] += tokens;
}

export function tokensAgainst(w: Window, before: Window, projectId?: string): ProjectTokens[] {
  const map = new Map<string, ProjectTokens>();
  for (const row of tokensWithin(w, projectId)) if (row.project_id) addTo(map, row.project_id, row.kind, row.tokens, 'tokens');
  for (const row of tokensWithin(before, projectId)) if (row.project_id) addTo(map, row.project_id, row.kind, row.tokens, 'before');
  return [...map.values()].map((p) => ({ ...p, kinds: p.kinds.sort((a, b) => b.tokens - a.tokens) })).sort((a, b) => b.tokens - a.tokens);
}

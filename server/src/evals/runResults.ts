import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { evalTrialsOf, getEvalCase, type EvalRun, type EvalTrial } from '../db.js';
import { listOf, readJson } from '../platform/stored.js';
import { transcriptOf } from './evalRun.js';
import { casesShare, compare, differs, passRate, PASSING_SCORE, type Compared, type Share } from './stats.shared.js';

const INFRA = 'infra';
const SHOWN_EVENTS = 200;
const EVENT_CHARS = 2000;

const TALLIED = /^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?) ([\s\S]*)$/;
const INFO_PASSED = 'info pass ';
const INFO_FAILED = 'info fail ';
export interface Reason { passed: boolean; text: string; info: boolean }
export function reasonOf(note: string): Reason {
  if (note.startsWith(INFO_PASSED)) return { passed: true, text: note.slice(INFO_PASSED.length), info: true };
  if (note.startsWith(INFO_FAILED)) return { passed: false, text: note.slice(INFO_FAILED.length), info: true };
  const read = TALLIED.exec(note);
  return read ? { passed: Number(read[1]) >= Number(read[2]), text: read[3] ?? '', info: false } : { passed: false, text: note, info: false };
}
export interface ShownTrial { rep: number; score: number; passed: boolean; outcome: string; infra: boolean; error: string; reasons: Reason[]; weighted: number }
export interface CaseRow { id: string; title: string; arms: Record<string, ShownTrial[]>; differs: boolean }
export interface Results { cases: CaseRow[]; shares: Record<string, Share>; compared: Compared | null; not_run: number }

const shownTrial = (trial: EvalTrial): ShownTrial => ({ rep: trial.rep, score: trial.score, passed: trial.score >= PASSING_SCORE, outcome: trial.outcome, infra: trial.outcome === INFRA, error: trial.error, reasons: readJson(trial.notes, listOf(z.string()), []).map(reasonOf), weighted: trial.weighted });
const scored = (trials: ShownTrial[]) => trials.filter((trial) => !trial.infra).map((trial) => trial.score);

export function resultsOf(run: EvalRun, arms: string[], caseIds: string[]): Results {
  const trials = evalTrialsOf(run.id);
  const rows = caseIds.map((id): CaseRow => {
    const mine = trials.filter((trial) => trial.case_id === id).sort((a, b) => a.rep - b.rep);
    const byArm = Object.fromEntries(arms.map((arm) => [arm, mine.filter((trial) => trial.arm === arm).map(shownTrial)]));
    const [first, ...rest] = arms;
    return { id, title: getEvalCase(id)?.title ?? id, arms: byArm, differs: rest.some((arm) => differs(scored(byArm[first ?? ''] ?? []), scored(byArm[arm] ?? []))) };
  }).sort((a, b) => Number(b.differs) - Number(a.differs));
  const ran = rows.filter((row) => arms.every((arm) => scored(row.arms[arm] ?? []).length > 0));
  const shares = Object.fromEntries(arms.map((arm) => [arm, casesShare(ran.map((row) => passRate(scored(row.arms[arm] ?? []))))]));
  const [before, after] = arms;
  const compared = before && after ? compare(ran.map((row) => ({ a: passRate(scored(row.arms[before] ?? [])), b: passRate(scored(row.arms[after] ?? [])) }))) : null;
  return { cases: rows, shares, compared, not_run: rows.length - ran.length };
}

const eventShape = z.object({ task_id: z.string(), kind: z.string(), actor: z.string(), text: z.string() });
const transcriptShape = z.object({ events: z.array(eventShape).default([]) });
export interface Transcript { events: { kind: string; actor: string; text: string }[] }

export function transcriptFor(run: EvalRun, trial: EvalTrial): Transcript {
  const file = transcriptOf(run, trial.record);
  const read = existsSync(file) ? readJson(readFileSync(file, 'utf8'), transcriptShape, { events: [] }) : { events: [] };
  return { events: read.events.slice(-SHOWN_EVENTS).map(({ kind, actor, text }) => ({ kind, actor, text: text.slice(0, EVENT_CHARS) })) };
}

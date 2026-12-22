import type { OnFail } from './outcomes.shared.js';

export type StageKind = string;
export interface LayoutPoint { x: number; y: number }
export const NOTE_COLORS = ['yellow', 'orange', 'red', 'green', 'blue', 'purple', 'gray'] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];
export const MAX_CANVAS_NOTE_CHARS = 4000;
export interface CanvasNote { x: number; y: number; w: number; h: number; text: string; color: NoteColor }
export interface StepGroup { name: string; description?: string; steps: string[] }
export interface PipelineLayout { steps: Record<string, LayoutPoint>; bends: Record<string, number[]>; notes?: Record<string, CanvasNote>; groups?: Record<string, StepGroup> }
export interface Stage { id: string; name: string; agent_id: string; kind: StageKind; note?: string; note_shown?: boolean; skills?: string[]; status?: string; settings?: Record<string, string>; policy?: StepPolicy; limits?: StepLimits; place?: string; members?: Stage[] }
export const MAX_STEP_NAME_CHARS = 60;
export const MAX_STEP_NOTE_CHARS = 200;
export const MAX_TRIES = 5;
export const MAX_WAIT_SECONDS = 3600;
export const MAX_STEP_MINUTES = 1440;
export interface StepLimits {
   files?: 'read';
   network?: 'local';
   browser?: 'off';
   tools?: string[];
   subagents?: number;
}
export interface StepPolicy {
   tries?: number;
   wait_seconds?: number;
   timeout_minutes?: number;
   on_fail?: OnFail;
   answer_hours?: number;
   alone?: boolean;
   off?: boolean;
}
export const START = '$start';
export const END = '$end';
export const PASS = 'pass';

export interface RouteLine { from: string; to: string; on: string }
export function routeLayers(lines: RouteLine[]): string[][] {
  const layers: string[][] = [];
  const seen = new Set<string>([START, END]);
  for (let wave = [START]; wave.length;) {
    const next = [...new Set(lines.filter((line) => wave.includes(line.from) && line.on === PASS && !seen.has(line.to)).map((line) => line.to))];
    next.forEach((id) => seen.add(id));
    if (next.length) layers.push(next);
    wave = next;
  }
  return layers;
}

export interface TaskReport {
  work?: { by: string; ts: number; summary: string; checks: { command: string; passed: boolean }[]; criteria: { text: string; met: boolean; evidence: string }[]; unfinished: string; unverified?: string; alsoChanged?: string; data?: Record<string, unknown>; unreported?: boolean };
  review?: { by: string; ts: number; verdict: string; summary: string; findings: number };
  held?: { ts: number; text: string; question?: boolean; asks?: string[]; turns?: number; unstarted?: boolean; conflict?: { with: string[]; files: string[]; tries: number; back: string } } | null;
  decided?: { ts: number; kind: 'accepted' | 'returned' | 'closed'; text: string; override?: string } | null;
  model_tool?: { lacks: string[] } | null;
}
export const NOTHING_MARK = 'nothing';
const ENDING_DOTS = /[.\s]+$/;
export const markSaid = (mark: string | undefined): string => {
  const said = (mark ?? '').trim();
  return said.replace(ENDING_DOTS, '').toLowerCase() === NOTHING_MARK ? '' : said;
};
export type OpenWork = { how: 'unfinished'; unfinished: string; unmet: string[] } | { how: 'unreported'; said: string };
export function openWorkOf(work: TaskReport['work']): OpenWork | null {
  if (!work) return null;
  if (work.unreported) return { how: 'unreported', said: work.summary };
  const unfinished = markSaid(work.unfinished);
  const unmet = work.criteria.filter((criterion) => !criterion.met).map((criterion) => criterion.text);
  return unfinished || unmet.length ? { how: 'unfinished', unfinished, unmet } : null;
}
const stored = (text: string | undefined, empty: string): unknown => { try { return JSON.parse(text || empty); } catch { return undefined; } };
export function taskReport(task: { report?: string }): TaskReport {
  const v = stored(task.report, '{}');
  return v && typeof v === 'object' ? v as TaskReport : {};
}
export interface Criterion { text: string; done: boolean }
export function taskCriteria(task: { criteria?: string }): Criterion[] {
  const v = stored(task.criteria, '[]');
  return Array.isArray(v) ? v.flatMap((x: unknown) => (x && typeof x === 'object' && 'text' in x && typeof x.text === 'string' ? [{ text: x.text, done: 'done' in x && x.done === true }] : [])) : [];
}
export const BRIEF_FIELDS = ['objective', 'deliver', 'scope', 'check'] as const;
export type BriefField = (typeof BRIEF_FIELDS)[number];
export type TaskBrief = Record<BriefField, string>;
export function taskBrief(task: { brief?: string }): TaskBrief {
  const v = stored(task.brief, '{}');
  const field = (key: BriefField): string => { const value: unknown = v && typeof v === 'object' ? Reflect.get(v, key) : undefined; return typeof value === 'string' ? value : ''; };
  return { objective: field('objective'), deliver: field('deliver'), scope: field('scope'), check: field('check') };
}
export function taskNeeds(task: { needs?: string }): string[] {
  const v = stored(task.needs, '[]');
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}
export const STOPPED_STATUS = 'blocked';
export const waitEnds = (waiter: { stage_id?: string | null }, need: { status: string }): boolean => need.status === 'done' || (!!waiter.stage_id && need.status === STOPPED_STATUS);

export const MAX_LOOPS = 10;

import { existsSync } from 'node:fs';
import { basename } from 'node:path';
import { z } from 'zod';
import { evidenceOfTask, listMemory, type Evidence, type Project, type Stage, type Task } from '../db.js';
import { git } from '../platform/gitRun.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { plain } from '../knowledge/search.js';
import { RULE_FILES } from '../knowledge/documents.js';
import { CHECKED_FIELD, COUNT_FIELD, DECISION_DEFAULTS, DECISION_SETTINGS, DECISION_SOURCES, type CheckedDecision, type DecisionBreak } from '../shapes/decisions.shared.js';
import { EVIDENCE_KIND } from '../shapes/evidence.shared.js';
import { ends, type Ended } from '../shapes/stepResult.shared.js';
import { PASS } from '../shapes/pipeline.shared.js';
import { EVIDENCE_SOURCE, ITEMS_FIELD, OPEN_FIELD, recordEvidence } from './evidence.js';
import { cutText } from './runtools.js';
import { FINDING_STATES, type RoundFinding } from './reviewRounds.js';

export const DECISIONS_MAX = 40;
export const DECISION_CHARS = 4000;
const HEADING = /^#\s+(.+)$/m;
const IMPORT_LINE = /^@\S+$/;
const TREE_LINE = '\n';
export const importsOnly = (text: string): boolean => text.split(TREE_LINE).map((line) => line.trim()).every((line) => !line || IMPORT_LINE.test(line));

export interface Decision extends CheckedDecision { text: string }
export interface Decisions { given: Decision[]; left: number; base: string }

const linesOf = (setting: string | undefined, fallback: string): string[] => (setting?.trim() ? setting : fallback).split(TREE_LINE).map((one) => one.trim()).filter(Boolean);

function pagesOf(projectId: string, kinds: string[]): Decision[] {
  return listMemory(projectId).filter((page) => page.status === 'active' && page.confirmed === 1 && kinds.includes(page.kind)).map((page) => ({ id: page.id, title: page.title, source: 'page', text: plain(page.body).trim() }));
}

const titleOf = (path: string, text: string): string => (RULE_FILES.includes(basename(path)) ? path : HEADING.exec(text)?.[1]?.trim() || path);

async function filesAt(cwd: string, base: string, patterns: string[]): Promise<Decision[]> {
  const globs = patterns.map((one) => new Bun.Glob(one));
  const paths = (await git(cwd, 'ls-tree', '-r', '--name-only', '--full-tree', base)).split(TREE_LINE).filter((path) => path && globs.some((glob) => glob.match(path)));
  const read = await Promise.all(paths.sort().map(async (path) => ({ path, text: (await git(cwd, 'show', `${base}:${path}`)).trim() })));
  return read.filter((one) => one.text && !importsOnly(one.text)).map((one) => ({ id: one.path, title: titleOf(one.path, one.text), source: 'file', text: one.text }));
}

async function baseOf(project: Pick<Project, 'repo_path' | 'base_branch'>, task: Pick<Task, 'worktree'>): Promise<{ cwd: string; base: string }> {
  if (task.worktree && existsSync(task.worktree)) return { cwd: task.worktree, base: (await git(task.worktree, 'merge-base', project.base_branch, 'HEAD')).trim() };
  return { cwd: project.repo_path, base: project.base_branch };
}

export async function decisionsOf(project: Pick<Project, 'id' | 'repo_path' | 'base_branch'>, task: Pick<Task, 'worktree'>, stage: Pick<Stage, 'settings'>): Promise<Decisions> {
  const { cwd, base } = await baseOf(project, task);
  const pages = pagesOf(project.id, linesOf(stage.settings?.[DECISION_SETTINGS.pages], DECISION_DEFAULTS.pages));
  const files = await filesAt(cwd, base, linesOf(stage.settings?.[DECISION_SETTINGS.records], DECISION_DEFAULTS.records));
  const all = [...pages, ...files];
  return { given: all.slice(0, DECISIONS_MAX), left: Math.max(0, all.length - DECISIONS_MAX), base };
}

function decisionText(one: Decision, base: string): string {
  if (one.text.length <= DECISION_CHARS) return one.text;
  const rest = one.source === 'page' ? m().decisionPageRest(one.id) : m().decisionFileRest(base, one.id);
  return `${cutText(one.text, DECISION_CHARS)}\n${rest}`;
}

export const decisionsBrief = (decisions: Decisions): string => decisions.given.map((one) => `## ${one.title} [${one.id}]\n${decisionText(one, decisions.base)}`).join('\n\n');

export const checkedOf = (decisions: Decision[]): CheckedDecision[] => decisions.map(({ id, title, source }) => ({ id, title, source }));

export function decisionsData(decisions: Decision[], findings: RoundFinding[]): Record<string, unknown> {
  const broken = new Set(findings.filter((one) => one.state === 'open').map((one) => one.decision));
  return { [CHECKED_FIELD]: checkedOf(decisions), [COUNT_FIELD]: decisions.length, [ITEMS_FIELD]: decisions.filter((one) => broken.has(one.id)).map((one) => one.title) };
}

export async function noDecisions(task: Task, project: Project, stage: Stage): Promise<Ended> {
  const said = m().noDecisions;
  await recordEvidence({ task, project, kind: EVIDENCE_KIND.decisions, step: stage.name, source: EVIDENCE_SOURCE.review, status: 'passed', data: { verdict: PASS, summary: said, findings: [], [OPEN_FIELD]: 0, ...decisionsData([], []) } });
  return ends(PASS, { note: said });
}

const checkedShape = z.object({ id: z.string(), title: z.string(), source: z.enum(DECISION_SOURCES) });
const recordedShape = z.object({
  checked: z.array(checkedShape).catch([]),
  findings: z.array(z.object({ decision: z.string().catch(''), file: z.string(), line: z.number().nullable(), end_line: z.number().nullable().catch(null), severity: z.string(), text: z.string(), state: z.enum(FINDING_STATES).catch('open') })).catch([]),
});
type Recorded = z.infer<typeof recordedShape>;
const recordedOf = (row: Evidence): Recorded => readJson(row.data, recordedShape, { checked: [], findings: [] });
const decisionRows = (taskId: string): Evidence[] => evidenceOfTask(taskId).filter((row) => row.kind === EVIDENCE_KIND.decisions);
const newestPerStep = (rows: Evidence[]): Evidence[] => rows.filter((row, at) => rows.findIndex((other) => other.step === row.step) === at);

export function decisionBreaks(taskId: string): DecisionBreak[] {
  return newestPerStep(decisionRows(taskId).filter((row) => !row.stale)).flatMap((row) => {
    const { checked, findings } = recordedOf(row);
    return findings.filter((one) => one.state === 'open').flatMap(({ decision: id, file, line, end_line, severity, text }) => {
      const decision = checked.find((one) => one.id === id);
      return decision ? [{ decision, file, line, end_line, severity, text }] : [];
    });
  });
}

export function decisionsReport(taskId: string) {
  const row = decisionRows(taskId)[0];
  if (!row) return null;
  const { checked, findings } = recordedOf(row);
  return { step: row.step, ts: row.ts, passed: row.status === 'passed', outdated: row.stale === 1, checked, findings: findings.map((one) => ({ ...one, title: checked.find((decision) => decision.id === one.decision)?.title ?? one.decision })) };
}

import { existsSync } from 'node:fs';
import { z } from 'zod';
import { addEvidence, addEvidenceKind, setEvidenceKind, evidenceKindByKey, evidenceKindList, evidenceOfTask, getTask, outdateEvidence, setTask, type Evidence, type EvidenceKind, type EvidenceStatus, type Project, type Task } from '../db.js';
import { commitWork, revisionOf, type CommitWriter } from '../platform/git.js';
import { readJson } from '../platform/stored.js';
import { checksOf, passes, type Check } from '../shapes/condition.shared.js';
import { announce } from '../platform/lifecycle.js';
import { EVIDENCE_KIND } from '../shapes/evidence.shared.js';
import { COUNT_FIELD } from '../shapes/decisions.shared.js';

export const EVIDENCE_SOURCE = { review: 'review', check: 'check', worker: 'worker', doubter: 'doubter', person: 'person', risk: 'risk' } as const;
export const OPEN_FIELD = 'open';
export const ITEMS_FIELD = 'items';
const YES = 'yes';
const hasStep = (kind: string): Check => ({ left: `{{task.has.${kind}}}`, operator: 'equals', right: YES });
const SHIPPED: { key: string; applies: Check[]; counts: string; shows: string }[] = [
  { key: EVIDENCE_KIND.review, applies: [hasStep('review')], counts: OPEN_FIELD, shows: '' },
  { key: EVIDENCE_KIND.check, applies: [hasStep('check')], counts: '', shows: '' },
  { key: EVIDENCE_KIND.goals, applies: [hasStep('work'), { left: '{{task.criteria}}', operator: 'greater', right: '0' }], counts: OPEN_FIELD, shows: '' },
  { key: EVIDENCE_KIND.risk, applies: [{ left: '{{evidence.risk.status}}', operator: 'not_equals', right: 'missing' }], counts: '', shows: 'places' },
  { key: EVIDENCE_KIND.fresh, applies: [hasStep(EVIDENCE_KIND.fresh)], counts: '', shows: '' },
  { key: EVIDENCE_KIND.decisions, applies: [hasStep(EVIDENCE_KIND.decisions)], counts: OPEN_FIELD, shows: COUNT_FIELD },
  { key: EVIDENCE_KIND.links, applies: [{ left: '{{evidence.links.status}}', operator: 'not_equals', right: 'missing' }], counts: OPEN_FIELD, shows: '' },
];

export function seedEvidenceKinds(): void {
  SHIPPED.forEach((kind, position) => {
    const known = evidenceKindByKey(kind.key);
    const defined = { applies: JSON.stringify(kind.applies), applies_combine: 'all', counts: kind.counts, shows: kind.shows };
    if (known) setEvidenceKind(known.id, defined);
    else addEvidenceKind({ key: kind.key, name: '', shipped: kind.key, applies: JSON.stringify(kind.applies), applies_combine: 'all', counts: kind.counts, shows: kind.shows, position, off: 0 });
  });
}

export interface Recorded { task: Task; project: Pick<Project, 'base_branch'>; kind: string; step: string; source: string; status: EvidenceStatus; data: Record<string, unknown> }
export async function recordEvidence(recorded: Recorded): Promise<Evidence> {
  const { task, project, kind, step, source, status, data } = recorded;
  const revision = await revisionOf(project, task.worktree);
  const outdated = revision ? outdateEvidence(task.id, revision.tree) : 0;
  const row = addEvidence({ task_id: task.id, kind, step, source, status, data: JSON.stringify(data), head: revision?.head ?? '', tree: revision?.tree ?? '', base: revision?.base ?? '', uncommitted: revision?.uncommitted ? 1 : 0, ts: Date.now() });
  setTask(task.id, {}, false);
  if (outdated > 0) announce('evidenceOutdated', { taskId: task.id, records: outdated });
  announce('evidenceRecorded', { taskId: task.id, kind, status, source });
  return row;
}

export async function stepSettled(taskId: string, project: Pick<Project, 'base_branch'>, message: string | CommitWriter): Promise<void> {
  const worktree = getTask(taskId)?.worktree;
  if (worktree && existsSync(worktree)) await commitWork(worktree, message);
  await evidenceMoved(taskId, project);
}

export async function evidenceMoved(taskId: string, project: Pick<Project, 'base_branch'>): Promise<void> {
  const task = getTask(taskId);
  const revision = task && (await revisionOf(project, task.worktree));
  const outdated = task && revision ? outdateEvidence(task.id, revision.tree) : 0;
  if (!task || outdated === 0) return;
  setTask(task.id, {}, false);
  announce('evidenceOutdated', { taskId: task.id, records: outdated });
}

export const EVIDENCE_STATES = ['passed', 'failed', 'outdated', 'missing'] as const;
export type EvidenceState = (typeof EVIDENCE_STATES)[number];
export interface EvidenceShown { kind: string; name: string; state: EvidenceState; open: number | null; head: string; uncommitted: boolean; sources: string[]; shown: string; items: string[] }
export const kindApplies = (kind: Pick<EvidenceKind, 'applies' | 'applies_combine'>, fill: (text: string) => string): boolean => passes(checksOf(kind.applies), kind.applies_combine === 'any' ? 'any' : 'all', fill);

const dataShape = z.record(z.string(), z.unknown());
const counted = (row: Evidence, field: string): number => {
  const value = readJson(row.data, dataShape, {})[field];
  return typeof value === 'number' ? value : 0;
};
const itemsOf = (row: Evidence | undefined): string[] => {
  const value = row ? readJson(row.data, dataShape, {})[ITEMS_FIELD] : undefined;
  return Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : [];
};
const latestPerSource = (rows: Evidence[]): Evidence[] => rows.filter((row, at) => rows.findIndex((other) => other.source === row.source) === at);

function shownKind(rows: Evidence[], counts: string, shows: string): Omit<EvidenceShown, 'kind' | 'name'> {
  const current = latestPerSource(rows.filter((row) => !row.stale));
  if (!current.length) {
    const last = rows[0];
    return { state: last ? 'outdated' : 'missing', open: null, head: last?.head ?? '', uncommitted: last?.uncommitted === 1, sources: last ? [last.source] : [], shown: '', items: [] };
  }
  const state: EvidenceState = current.some((row) => row.status === 'failed') ? 'failed' : 'passed';
  const open = counts ? current.reduce((sum, row) => sum + counted(row, counts), 0) : null;
  const value = shows ? readJson(current[0]?.data ?? '', dataShape, {})[shows] : undefined;
  return { state, open, head: current[0]?.head ?? '', uncommitted: current[0]?.uncommitted === 1, sources: current.map((row) => row.source), shown: typeof value === 'string' || typeof value === 'number' ? String(value) : '', items: state === 'failed' ? [...new Set(current.flatMap(itemsOf))] : [] };
}

export function evidenceShown(task: Pick<Task, 'id'>, fill: (text: string) => string): EvidenceShown[] {
  const records = evidenceOfTask(task.id);
  return evidenceKindList().flatMap((kind) => {
    if (kind.off || !kindApplies(kind, fill)) return [];
    return [{ kind: kind.key, name: kind.name, ...shownKind(records.filter((row) => row.kind === kind.key), kind.counts, kind.shows) }];
  });
}

export function evidenceValue(taskId: string, path: string): string {
  const [key = '', field = '', dataField = ''] = path.split('.');
  const rows = evidenceOfTask(taskId).filter((row) => row.kind === key);
  if (field === 'data') {
    const value = readJson(rows.find((row) => !row.stale)?.data ?? '', dataShape, {})[dataField];
    return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
  }
  const shown = shownKind(rows, evidenceKindByKey(key)?.counts ?? '', '');
  if (field !== 'open') return shown.state;
  return shown.state === 'missing' || shown.state === 'outdated' ? '' : String(shown.open ?? 0);
}

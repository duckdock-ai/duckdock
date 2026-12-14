import { existsSync } from 'node:fs';
import { z } from 'zod';
import { addEvidence, addEvidenceKind, evidenceKindByKey, evidenceKindList, evidenceOfTask, getTask, outdateEvidence, setTask, type Evidence, type EvidenceApplies, type EvidenceStatus, type Project, type Task } from '../db.js';
import { commitWork, revisionOf } from '../platform/git.js';
import { readJson } from '../platform/stored.js';

export const EVIDENCE_KIND = { review: 'review', check: 'check', goals: 'goals' } as const;
export const EVIDENCE_SOURCE = { review: 'review', check: 'check', worker: 'worker', doubter: 'doubter', person: 'person' } as const;
export const OPEN_FIELD = 'open';
const SHIPPED: { key: string; applies: EvidenceApplies; counts: string }[] = [
  { key: EVIDENCE_KIND.review, applies: 'review', counts: OPEN_FIELD },
  { key: EVIDENCE_KIND.check, applies: 'check', counts: '' },
  { key: EVIDENCE_KIND.goals, applies: 'criteria', counts: OPEN_FIELD },
];

export function seedEvidenceKinds(): void {
  SHIPPED.forEach((kind, position) => {
    if (!evidenceKindByKey(kind.key)) addEvidenceKind({ key: kind.key, name: '', shipped: kind.key, applies: kind.applies, counts: kind.counts, position, off: 0 });
  });
}

export interface Recorded { task: Task; project: Pick<Project, 'base_branch'>; kind: string; step: string; source: string; status: EvidenceStatus; data: Record<string, unknown> }
export async function recordEvidence(recorded: Recorded): Promise<Evidence> {
  const { task, project, kind, step, source, status, data } = recorded;
  const revision = await revisionOf(project, task.worktree);
  if (revision) outdateEvidence(task.id, revision.tree);
  const row = addEvidence({ task_id: task.id, kind, step, source, status, data: JSON.stringify(data), head: revision?.head ?? '', tree: revision?.tree ?? '', base: revision?.base ?? '', uncommitted: revision?.uncommitted ? 1 : 0, ts: Date.now() });
  setTask(task.id, {}, false);
  return row;
}

export async function stepSettled(taskId: string, project: Pick<Project, 'base_branch'>, message: string): Promise<void> {
  const worktree = getTask(taskId)?.worktree;
  if (worktree && existsSync(worktree)) await commitWork(worktree, message);
  await evidenceMoved(taskId, project);
}

export async function evidenceMoved(taskId: string, project: Pick<Project, 'base_branch'>): Promise<void> {
  const task = getTask(taskId);
  const revision = task && (await revisionOf(project, task.worktree));
  if (task && revision && outdateEvidence(task.id, revision.tree) > 0) setTask(task.id, {}, false);
}

export const EVIDENCE_STATES = ['passed', 'failed', 'outdated', 'missing'] as const;
export type EvidenceState = (typeof EVIDENCE_STATES)[number];
export interface EvidenceShown { kind: string; name: string; state: EvidenceState; open: number | null; head: string; uncommitted: boolean; sources: string[] }
export type TaskFacts = Record<Exclude<EvidenceApplies, 'always'>, boolean>;

const dataShape = z.record(z.string(), z.unknown());
const counted = (row: Evidence, field: string): number => {
  const value = readJson(row.data, dataShape, {})[field];
  return typeof value === 'number' ? value : 0;
};
const latestPerSource = (rows: Evidence[]): Evidence[] => rows.filter((row, at) => rows.findIndex((other) => other.source === row.source) === at);

function shownKind(rows: Evidence[], counts: string): Omit<EvidenceShown, 'kind' | 'name'> {
  const current = latestPerSource(rows.filter((row) => !row.stale));
  if (!current.length) {
    const last = rows[0];
    return { state: last ? 'outdated' : 'missing', open: null, head: last?.head ?? '', uncommitted: last?.uncommitted === 1, sources: last ? [last.source] : [] };
  }
  const state: EvidenceState = current.some((row) => row.status === 'failed') ? 'failed' : 'passed';
  const open = counts ? current.reduce((sum, row) => sum + counted(row, counts), 0) : null;
  return { state, open, head: current[0]?.head ?? '', uncommitted: current[0]?.uncommitted === 1, sources: current.map((row) => row.source) };
}

export function evidenceShown(task: Pick<Task, 'id'>, facts: TaskFacts): EvidenceShown[] {
  const records = evidenceOfTask(task.id);
  return evidenceKindList().flatMap((kind) => {
    const rows = records.filter((row) => row.kind === kind.key);
    const applies = kind.applies === 'always' || facts[kind.applies];
    if (kind.off || !applies) return [];
    return [{ kind: kind.key, name: kind.name, ...shownKind(rows, kind.counts) }];
  });
}

export function evidenceValue(taskId: string, path: string): string {
  const [key = '', field = ''] = path.split('.');
  const shown = shownKind(evidenceOfTask(taskId).filter((row) => row.kind === key), evidenceKindByKey(key)?.counts ?? '');
  if (field !== 'open') return shown.state;
  return shown.state === 'missing' || shown.state === 'outdated' ? '' : String(shown.open ?? 0);
}

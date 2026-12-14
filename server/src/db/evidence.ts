import { and, asc, desc, eq, gte, ne, sql } from 'drizzle-orm';
import { orm } from './connection.js';
import { newId } from './core.js';
import { evidence, evidenceKinds, tasks, type Evidence, type EvidenceKind } from './schema/index.js';

export { EVIDENCE_APPLIES, EVIDENCE_STATUSES, type Evidence, type EvidenceApplies, type EvidenceKind, type EvidenceStatus } from './schema/index.js';
const RECORDS_LISTED = 200;

export const evidenceKindList = (): EvidenceKind[] => orm.select().from(evidenceKinds).orderBy(asc(evidenceKinds.position), asc(evidenceKinds.created)).all();
export const evidenceKindByKey = (key: string): EvidenceKind | undefined => orm.select().from(evidenceKinds).where(eq(evidenceKinds.key, key)).get();
export const addEvidenceKind = (row: Omit<EvidenceKind, 'id' | 'created'>): EvidenceKind => orm.insert(evidenceKinds).values({ ...row, id: newId(), created: Date.now() }).returning().get();
export const setEvidenceKind = (id: string, fields: Partial<Pick<EvidenceKind, 'name' | 'applies' | 'counts' | 'position' | 'off'>>): EvidenceKind | undefined => orm.update(evidenceKinds).set(fields).where(eq(evidenceKinds.id, id)).returning().get();
export const removeEvidenceKind = (id: string): void => { orm.delete(evidenceKinds).where(eq(evidenceKinds.id, id)).run(); };

export const evidenceOfTask = (taskId: string): Evidence[] => orm.select().from(evidence).where(eq(evidence.task_id, taskId)).orderBy(desc(evidence.ts), desc(sql`rowid`)).limit(RECORDS_LISTED).all();
export const addEvidence = (row: Omit<Evidence, 'id' | 'stale'>): Evidence => orm.insert(evidence).values({ ...row, id: newId() }).returning().get();
export const outdateEvidence = (taskId: string, tree: string): number => orm.update(evidence).set({ stale: 1 })
  .where(and(eq(evidence.task_id, taskId), eq(evidence.stale, 0), ne(evidence.tree, ''), ne(evidence.tree, tree))).run().changes;
export const projectEvidenceSince = (projectId: string, kind: string, since: number): Evidence[] => orm.select({ row: evidence }).from(evidence).innerJoin(tasks, eq(tasks.id, evidence.task_id))
  .where(and(eq(tasks.project_id, projectId), eq(evidence.kind, kind), gte(evidence.ts, since))).all().map((one) => one.row);

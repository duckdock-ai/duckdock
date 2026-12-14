import { and, asc, count, eq, like } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { orm } from './connection.js';
import './core.js';
import { memoryProposals, type Proposal, type ProposalStatus } from './schema/index.js';

export type { Proposal, ProposalStatus } from './schema/index.js';
const changed = () => announce({ type: 'state' });
export const getProposal = (id: string): Proposal | undefined => orm.select().from(memoryProposals).where(eq(memoryProposals.id, id)).get();
export const taskProposals = (taskId: string): Proposal[] => orm.select().from(memoryProposals).where(eq(memoryProposals.task_id, taskId)).orderBy(asc(memoryProposals.created)).all();
export const openProposals = (): Proposal[] => orm.select().from(memoryProposals).where(eq(memoryProposals.status, 'open')).orderBy(asc(memoryProposals.created)).all();
export const proposalsNaming = (projectId: string, kind: Proposal['kind'], text: string): number => orm.select({ n: count() }).from(memoryProposals).where(and(eq(memoryProposals.project_id, projectId), eq(memoryProposals.kind, kind), like(memoryProposals.body, `%${text.replace(/[%_\\]/g, '')}%`))).get()?.n ?? 0;
export function addProposal(p: Omit<Proposal, 'status' | 'decided_by' | 'decided' | 'created'>): Proposal {
  const added = orm.insert(memoryProposals).values({ ...p, created: Date.now() }).returning().get();
  changed();
  return added;
}
export function rewriteProposal(id: string, p: { title: string; body: string; reason: string; author: string }) {
  orm.update(memoryProposals).set(p).where(eq(memoryProposals.id, id)).run();
  changed();
}
export function decideProposal(id: string, status: ProposalStatus, by: string) {
  orm.update(memoryProposals).set({ status, decided_by: by, decided: Date.now() }).where(eq(memoryProposals.id, id)).run();
  changed();
}

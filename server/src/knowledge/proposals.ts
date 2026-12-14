import { z } from 'zod';
import { CommandError, actorName, define, isPerson } from '../platform/command.js';
import { addProposal, decideProposal, getMemory, getMemoryVersion, getProposal, getTask, newId, rewriteProposal, saveMemory, taskProposals, type MemoryEntry, type MemoryKind, type Proposal } from '../db.js';
import { m } from '../platform/i18n.js';
import { when } from '../platform/lifecycle.js';
import { mergeSections } from './sections.shared.js';
import { present } from '../platform/present.shared.js';

const DOCK = 'dock';
const REASON_MAX = 300;

const openOf = (taskId: string) => taskProposals(taskId).filter((p) => p.status === 'open');
const asPage = (p: Proposal, page: MemoryEntry | undefined): MemoryEntry => ({
  ...(page ?? { project_id: p.project_id, version: 0, status: 'active', parent_id: p.parent_id, position: 0, pinned: 0, icon: '', properties: '', props: '', layout: '{}', task_id: p.task_id, created: p.created, updated: p.created, origin: 'agent' as const, confirmed: 0 }),
  id: p.memory_id ?? p.id, kind: p.kind, title: p.title, body: p.body, author: p.author,
});
const MAX_TITLE_CHARS = 200;
export function seenPage(id: string, taskId: string | null): MemoryEntry | undefined {
  const page = getMemory(id);
  const mine = taskId ? openOf(taskId).find((p) => (p.memory_id ?? p.id) === id) : undefined;
  return mine ? asPage(mine, page) : page;
}

interface Proposed { projectId: string; taskId: string; author: string; id?: string; parent?: string; kind: MemoryKind; title: string; body: string; reason?: string }
export function propose(p: Proposed): Proposal {
  const reason = (p.reason ?? '').trim().slice(0, REASON_MAX);
  const mine = p.id ? openOf(p.taskId).find((x) => (x.memory_id ?? x.id) === p.id) : undefined;
  if (mine) { rewriteProposal(mine.id, { title: p.title, body: p.body, reason: reason || mine.reason, author: p.author }); return present(getProposal(mine.id), 'proposal'); }
  const page = p.id ? getMemory(p.id) : undefined;
  if (p.id && page?.project_id !== p.projectId) throw new CommandError('not_found', m().memoryNotFound);
  return addProposal({ id: newId(), project_id: p.projectId, task_id: p.taskId, memory_id: page?.id ?? null, parent_id: page ? page.parent_id : p.parent ?? null, base_version: page?.version ?? null, kind: p.kind, title: p.title, body: p.body, reason, author: p.author });
}

export const isStale = (p: Proposal): boolean => {
  const page = p.memory_id ? getMemory(p.memory_id) : undefined;
  return !!page && page.version !== p.base_version && merged(p, page) === null;
};
function merged(p: Proposal, page: MemoryEntry): string | null {
  if (page.version === p.base_version) return p.body;
  const base = p.memory_id && p.base_version !== null ? getMemoryVersion(p.memory_id, p.base_version) : undefined;
  return base && base.title === p.title ? mergeSections(base.body, p.body, page.body) : null;
}
function land(p: Proposal, by: { name: string; person: boolean }, force = false): void {
  const page = p.memory_id ? getMemory(p.memory_id) : undefined;
  const body = page ? (force ? p.body : merged(p, page)) : p.body;
  if (body === null) throw new CommandError('conflict', m().proposalStale);
  if (page) saveMemory({ id: page.id, project_id: p.project_id, kind: p.kind, title: p.title, body, author: p.author, origin: 'agent', accepted: by.person, task_id: p.task_id });
  else saveMemory({ as: p.id, project_id: p.project_id, kind: p.kind, title: p.title, body: p.body, author: p.author, origin: 'agent', accepted: by.person, task_id: p.task_id, parent_id: p.parent_id });
  decideProposal(p.id, 'accepted', by.name);
}
when('runOver', ({ taskId, how }) => {
  if (how !== 'done') return;
  for (const p of openOf(taskId)) { try { land(p, { name: DOCK, person: false }); } catch (e) { if (!(e instanceof CommandError)) throw e; } }
});

export interface ShownProposal extends Proposal { current: string; stale: boolean }
const shown = (p: Proposal): ShownProposal => ({ ...p, current: (p.memory_id ? getMemory(p.memory_id)?.body : '') ?? '', stale: p.status === 'open' && isStale(p) });
const reach = (id: string): Proposal => { const p = getProposal(id); if (!p) throw new CommandError('not_found', m().proposalMissing); return p; };
const open = (id: string): Proposal => { const p = reach(id); if (p.status !== 'open') throw new CommandError('conflict', m().proposalDecided); return p; };

export const proposalList = define({
  name: 'proposal.list',
  effect: 'read',
  description: 'The changes to the knowledge a task proposes, with the current text of each page.',
  input: z.object({ task_id: z.string() }),
  run: ({ task_id }) => { if (!getTask(task_id)) throw new CommandError('not_found', m().taskNotFound); return taskProposals(task_id).map(shown); },
});
export const proposalAccept = define({
  name: 'proposal.accept',
  effect: 'write',
  description: 'Accept a proposed change to the knowledge now, without waiting for its task to be done. Pass title or body to accept an edited text; force writes over a newer change of the same section.',
  input: z.object({ id: z.string(), title: z.string().trim().min(1).max(MAX_TITLE_CHARS).optional(), body: z.string().optional(), force: z.boolean().default(false) }),
  run: ({ id, title, body, force }, actor) => {
    const p = open(id);
    land({ ...p, title: title ?? p.title, body: body ?? p.body }, { name: actorName(actor), person: isPerson(actor) }, force);
    return shown(reach(id));
  },
});
export const proposalReject = define({
  name: 'proposal.reject',
  effect: 'write',
  description: 'Reject a proposed change to the knowledge: the page stays as it is.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => { decideProposal(open(id).id, 'rejected', actorName(actor)); return shown(reach(id)); },
});

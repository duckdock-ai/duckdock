import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { announce } from '../platform/bus.js';
import { CommandError, define, type Listed } from '../platform/command.js';
import type { Draft, DraftItem } from '../platform/draft.shared.js';
import { m } from '../platform/i18n.js';
import { asking, settleQuestion } from './chatQuestions.js';
import type { Desk } from './leadDesk.js';

const DRAFT_ID_CHARS = 8;
const MAX_SUMMARY_CHARS = 1500;
export const MAX_DRAFT_ITEMS = 12;

interface Open { draft: Draft; question: string; saved: string | null; answer: string | null; skipped: Set<number> }
const opened = new Map<string, Open>();
const confirmedRun = new AsyncLocalStorage<true>();
export const draftConfirmed = (): boolean => confirmedRun.getStore() === true;
export const openDraft = (projectId: string): Draft | null => opened.get(projectId)?.draft ?? null;

const savedId = (output: unknown): string | null => {
  if (!output || typeof output !== 'object') return null;
  if ('id' in output && typeof output.id === 'string') return output.id;
  return 'name' in output && typeof output.name === 'string' ? output.name : null;
};

function shown(desk: Desk, draft: Draft | null, ended: { id: string; saved: string | null } | null) {
  announce({ type: 'draft', project_id: desk.project.id, person: desk.turn.sender?.id ?? null, draft, ended });
}

export interface Change { command: Listed; input: Record<string, unknown>; title: string }
export const draftItem = ({ command, input, title }: Change): DraftItem => {
  const form = command.form(input);
  return { command: command.name, title, input, place: form?.place ?? null, card: form?.card ?? !form, shows: form?.shows ?? null, change: form?.change ?? null, shape: command.shape() };
};

function saveAll(desk: Desk, open: Open, commands: Listed[]) {
  const results = open.draft.items.map((item, i) => {
    const command = commands[i];
    if (!command || open.skipped.has(i)) return { title: item.title, saved: false };
    try {
      return { title: item.title, saved: true, result: confirmedRun.run(true, () => command.run(item.input, desk.lead)) };
    } catch (e) {
      if (e instanceof CommandError) return { title: item.title, saved: false, refused: e.message };
      throw e;
    }
  });
  const first = results.find((r) => r.saved && 'result' in r);
  shown(desk, null, { id: open.draft.id, saved: first && 'result' in first ? savedId(first.result) : null });
  return results.length === 1 ? results[0] : results;
}

export async function propose(desk: Desk, summary: string, changes: Change[]): Promise<unknown> {
  const draft: Draft = { id: randomUUID().slice(0, DRAFT_ID_CHARS), project_id: desk.project.id, summary: summary.slice(0, MAX_SUMMARY_CHARS), items: changes.map(draftItem) };
  const question = m().draftAsk(draft.summary);
  const open: Open = { draft, question, saved: null, answer: null, skipped: new Set() };
  opened.set(desk.project.id, open);
  shown(desk, draft, null);
  const options = [{ label: m().draftSave, description: changes.length > 1 ? m().draftSaveAll(changes.length) : '' }, { label: m().draftDiscard, description: '' }];
  const reply = await asking(desk.project.id, { questions: [{ question, header: m().draftHeader, multiSelect: false, options }] }, desk.signal);
  if (opened.get(desk.project.id) === open) opened.delete(desk.project.id);
  const answer = open.answer ?? reply.answers?.[question] ?? null;
  if (open.saved !== null) { shown(desk, null, { id: draft.id, saved: open.saved }); return m().draftSavedByPerson(open.saved); }
  if (answer !== m().draftSave) { shown(desk, null, { id: draft.id, saved: null }); return !answer || answer === m().draftDiscard ? m().draftDiscarded : m().draftChange(answer); }
  return saveAll(desk, open, changes.map((c) => c.command));
}

function settled(projectId: string, id: string, settle: (open: Open) => void) {
  const open = opened.get(projectId);
  if (open?.draft.id !== id) throw new CommandError('conflict', m().draftClosed);
  settle(open);
  settleQuestion(projectId, { answers: { [open.question]: open.answer ?? m().draftSave } });
}

const keepProject = (was: Record<string, unknown>, given: Record<string, unknown>) => ({ ...given, ...('project_id' in was ? { project_id: was.project_id } : {}) });

export const draftSave = define({
  name: 'draft.save', lead: 'never', effect: 'write',
  description: 'Answer an open draft of the lead agent from the panel: save it, with the values the person changed (items, in the order of the draft: take false leaves a change out, input replaces its values), or say that the person already saved it from the form (saved, the id of what was saved).',
  input: z.object({
    project_id: z.string(), id: z.string(), saved: z.string().optional(),
    items: z.array(z.object({ take: z.boolean(), input: z.record(z.string(), z.unknown()).optional() })).max(MAX_DRAFT_ITEMS).optional(),
  }),
  run: ({ project_id, id, items, saved }) => settled(project_id, id, (open) => {
    if (saved !== undefined) open.saved = saved;
    const given = items ?? [];
    open.draft = { ...open.draft, items: open.draft.items.map((item, i) => { const edit = given[i]?.input; return edit ? { ...item, input: keepProject(item.input, edit) } : item; }) };
    given.forEach((edit, i) => { if (!edit.take) open.skipped.add(i); });
    if (given.length && given.every((edit) => !edit.take)) open.answer = m().draftDiscard;
  }),
});

export const draftDiscard = define({
  name: 'draft.discard', lead: 'never', effect: 'write',
  description: 'Close an open draft of the lead agent without saving it.',
  input: z.object({ project_id: z.string(), id: z.string() }),
  run: ({ project_id, id }) => settled(project_id, id, (open) => { open.answer = m().draftDiscard; }),
});

import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { announce } from '../platform/bus.js';
import { CommandError, define, personOf, type Actor, type Listed, type PersonRef } from '../platform/command.js';
import { getConversation, projectTasks, seesConversation, type Task } from '../db.js';
import { signedBy } from '../people/people.ee.js';
import { refOf, type Draft, type DraftItem } from '../platform/draft.shared.js';
import { m } from '../platform/i18n.js';
import { asking, settleQuestion, type Lane } from './chatQuestions.js';
import type { Desk } from './leadDesk.js';

const DRAFT_ID_CHARS = 8;
const MAX_SUMMARY_CHARS = 1500;
export const MAX_DRAFT_ITEMS = 12;

interface Open { draft: Draft; lane: Lane; question: string; saved: string | null; answer: string | null; skipped: Set<number>; pressedBy?: PersonRef | undefined }
const opened = new Map<string, Open>();
const confirmedRun = new AsyncLocalStorage<true>();
export const draftConfirmed = (): boolean => confirmedRun.getStore() === true;
export const openDraft = (conversationId: string): Draft | null => opened.get(conversationId)?.draft ?? null;

const savedId = (output: unknown): string | null => {
  if (!output || typeof output !== 'object') return null;
  if ('id' in output && typeof output.id === 'string') return output.id;
  return 'name' in output && typeof output.name === 'string' ? output.name : null;
};

function shown(desk: Desk, draft: Draft | null, ended: { id: string; saved: string | null } | null) {
  announce({ type: 'draft', project_id: desk.project.id, person: desk.turn.sender?.id ?? null, draft, ended });
}

const MIN_ID_CHARS = 8;
const HEX_WORD = new RegExp(`\\b[0-9a-f]{${MIN_ID_CHARS},}\\b`, 'g');
const taskOfWord = (word: string, tasks: Pick<Task, 'id' | 'title'>[]) => { const found = tasks.filter((task) => task.id.startsWith(word)); return found.length === 1 ? found[0] : undefined; };
const withTaskTitles = (text: string, tasks: Pick<Task, 'id' | 'title'>[]): string => text.replace(HEX_WORD, (word) => { const task = taskOfWord(word, tasks); return task ? `"${task.title}"` : word; });

export interface Change { command: Listed; input: Record<string, unknown>; title: string; ref?: string | undefined }
export const draftItem = ({ command, input, title, ref }: Change): DraftItem => {
  const form = command.form(input);
  return { command: command.name, title, input, place: form?.place ?? null, card: form?.card ?? !form, shows: form?.shows ?? null, change: form?.change ?? null, shape: command.shape(), ref: ref ?? null };
};

const madeId = (made: Map<string, string>, value: unknown): unknown => { const ref = refOf(value); return ref === null ? value : made.get(ref) ?? value; };
const withMade = (input: Record<string, unknown>, made: Map<string, string>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(input).map(([key, value]) => [key, Array.isArray(value) ? value.map((one) => madeId(made, one)) : madeId(made, value)]));

function saveAll(desk: Desk, open: Open, commands: Listed[]) {
  const lead = open.pressedBy ? { ...desk.lead, behalf: open.pressedBy } : desk.lead;
  const made = new Map<string, string>();
  const results = open.draft.items.map((item, i) => {
    const command = commands[i];
    if (!command || open.skipped.has(i)) return { title: item.title, saved: false };
    try {
      const result = confirmedRun.run(true, () => command.run(withMade(item.input, made), lead));
      const id = savedId(result);
      if (item.ref && id) made.set(item.ref, id);
      return { title: item.title, saved: true, result };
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
  const tasks = projectTasks(desk.project.id);
  const named = changes.map((change) => ({ ...change, title: withTaskTitles(change.title, tasks) }));
  const draft: Draft = { id: randomUUID().slice(0, DRAFT_ID_CHARS), project_id: desk.project.id, summary: withTaskTitles(summary, tasks).slice(0, MAX_SUMMARY_CHARS), items: named.map(draftItem) };
  const question = m().draftAsk(draft.summary);
  const lane: Lane = { projectId: desk.project.id, conversationId: desk.lead.conversationId ?? '' };
  const open: Open = { draft, lane, question, saved: null, answer: null, skipped: new Set() };
  opened.set(lane.conversationId, open);
  shown(desk, draft, null);
  const options = [{ label: m().draftSave, description: changes.length > 1 ? m().draftSaveAll(changes.length) : '' }, { label: m().draftDiscard, description: '' }];
  const reply = await asking(lane, { questions: [{ question, header: m().draftHeader, multiSelect: false, options }] }, desk.signal);
  if (opened.get(lane.conversationId) === open) opened.delete(lane.conversationId);
  const answer = open.answer ?? reply.answers?.[question] ?? null;
  if (open.saved !== null) { shown(desk, null, { id: draft.id, saved: open.saved }); return m().draftSavedByPerson(open.saved); }
  if (answer !== m().draftSave) { shown(desk, null, { id: draft.id, saved: null }); return !answer || answer === m().draftDiscard ? m().draftDiscarded : m().draftChange(answer); }
  return saveAll(desk, open, changes.map((c) => c.command));
}

function settled(projectId: string, id: string, actor: Actor, settle: (open: Open) => void) {
  const viewer = signedBy(personOf(actor));
  const open = [...opened.values()].find((one) => one.draft.id === id && one.lane.projectId === projectId && seesConversation(getConversation(one.lane.conversationId) ?? { person_id: '', shared: 0 }, viewer));
  if (!open) throw new CommandError('conflict', m().draftClosed);
  open.pressedBy = personOf(actor);
  settle(open);
  settleQuestion(open.lane, { answers: { [open.question]: open.answer ?? m().draftSave } });
}

const keepProject = (was: Record<string, unknown>, given: Record<string, unknown>) => ({ ...given, ...('project_id' in was ? { project_id: was.project_id } : {}) });

export const draftSave = define({
  name: 'draft.save', lead: 'never', effect: 'write',
  description: 'Answer an open draft of the lead agent from the panel: save it, with the values the person changed (items, in the order of the draft: take false leaves a change out, input replaces its values), or say that the person already saved it from the form (saved, the id of what was saved).',
  input: z.object({
    project_id: z.string(), id: z.string(), saved: z.string().optional(),
    items: z.array(z.object({ take: z.boolean(), input: z.record(z.string(), z.unknown()).optional() })).max(MAX_DRAFT_ITEMS).optional(),
  }),
  run: ({ project_id, id, items, saved }, actor) => settled(project_id, id, actor, (open) => {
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
  run: ({ project_id, id }, actor) => settled(project_id, id, actor, (open) => { open.answer = m().draftDiscard; }),
});

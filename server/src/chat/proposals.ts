import { z } from 'zod';
import { addChat, getChatMessage, setChatText } from '../db.js';
import { CommandError, commandNamed, define, isPerson, personOf, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { parseJson } from '../platform/stored.js';
import { noteDecided } from '../people/attention.js';
import { actionCards } from './actionCards.js';
import { seenConversation } from './conversationAccess.js';
import { NOT_DONE, type ProposalItem, type ProposalResult } from './proposal.shared.js';

export const MAX_PROPOSAL_ITEMS = 20;
export const PERSON_ASKED = 'person_asked';
const item = z.object({ command: z.string(), title: z.string(), shown: z.string(), input: z.record(z.string(), z.unknown()) });
const result = z.object({ title: z.string(), ok: z.boolean(), said: z.string() });
const stored = z.object({ items: z.array(item), done: z.object({ at: z.number(), by: z.string(), results: z.array(result) }).nullable().default(null) });

export interface ProposalPlace { projectId: string; conversationId: string; turn: object }
const openOfTurn = new WeakMap<object, number>();

const proposedText = (title: string, count: number) => `${NOT_DONE} this conversation is in Discuss, where you only read and propose. "${title}" was put on the proposal card in the chat (${count} ${count === 1 ? 'change' : 'changes'} on it); the person runs it with Do it. If the person's message asked for this change, call it again with their words in ${PERSON_ASKED}. Otherwise say in a sentence or two what you propose and why, and do not try another way.`;
const fullText = `${NOT_DONE} the proposal card of this turn already holds ${MAX_PROPOSAL_ITEMS} changes. Say what else you would do in words.`;

export function proposeChange(place: ProposalPlace, change: ProposalItem): string {
  const open = openOfTurn.get(place.turn);
  const line = open === undefined ? undefined : getChatMessage(open);
  const was = line ? parseJson(line.text, stored) : null;
  if (line && was && !was.done) {
    if (was.items.length >= MAX_PROPOSAL_ITEMS) return fullText;
    setChatText(line.id, JSON.stringify({ ...was, items: [...was.items, change] }));
    return proposedText(change.title, was.items.length + 1);
  }
  const made = addChat(place.projectId, 'proposal', JSON.stringify({ items: [change], done: null }), { conversationId: place.conversationId });
  openOfTurn.set(place.turn, made.id);
  return proposedText(change.title, 1);
}

async function runOne(one: ProposalItem, lead: Actor): Promise<ProposalResult> {
  const command = commandNamed(one.command);
  if (!command || command.lead === 'never') return { title: one.title, ok: false, said: m().noSuchCommand(one.command) };
  try {
    await command.run(one.input, lead);
    return { title: one.title, ok: true, said: '' };
  } catch (e) {
    if (e instanceof CommandError) return { title: one.title, ok: false, said: e.message };
    throw e;
  }
}

const doneText = (results: ProposalResult[]) => `The person pressed Do it on your proposal. Done: ${results.filter((one) => one.ok).map((one) => `"${one.title}"`).join(', ') || 'nothing'}.${results.some((one) => !one.ok) ? ` Refused: ${results.filter((one) => !one.ok).map((one) => `"${one.title}" (${one.said})`).join(', ')}.` : ''}`;
const running = new Set<number>();

export const proposalRun = define({
  name: 'chat.proposal_run', lead: 'never', effect: 'write',
  description: 'Do what the lead agent proposed in a Discuss conversation: every change on the proposal card runs once, in order, on behalf of the person who pressed Do it. A proposal is done once.',
  input: z.object({ project_id: z.string(), message_id: z.coerce.number().int() }),
  run: async ({ project_id, message_id }, actor) => {
    if (!isPerson(actor)) throw new CommandError('forbidden', m().roleForbids);
    const line = getChatMessage(message_id);
    if (!line || line.project_id !== project_id || line.role !== 'proposal' || !seenConversation(line.conversation_id ?? '', actor)) throw new CommandError('not_found', m().chatProposalMissing);
    const proposal = parseJson(line.text, stored);
    if (proposal.done || running.has(line.id)) throw new CommandError('conflict', m().chatProposalDone);
    running.add(line.id);
    try {
      const conversationId = line.conversation_id ?? '';
      const person = personOf(actor);
      const lead: Actor = { kind: 'lead', projectId: project_id, conversationId, behalf: person, mode: 'auto', confirmed: () => true, did: actionCards(project_id, conversationId, person) };
      const results: ProposalResult[] = [];
      for (const one of proposal.items) results.push(await runOne(one, lead));
      setChatText(line.id, JSON.stringify({ ...proposal, done: { at: Date.now(), by: person?.name ?? '', results } }));
      noteDecided(conversationId, doneText(results));
      return results;
    } finally { running.delete(line.id); }
  },
});

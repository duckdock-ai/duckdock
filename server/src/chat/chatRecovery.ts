import { randomUUID } from 'node:crypto';
import { addChat, changeInputs, conversationsWithQueued, getConversation, getProject, inputOf, pruneInputs, putInputsFirst, setChatOutcome, startedInputs, unknownInputs, type ChatInputRow } from '../db.js';
import { CommandError, personOf, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { DAY_MS } from '../platform/units.js';
import { resumeChat } from './chat.js';
import { payloadOf } from './chatInputs.js';
import { CUT_TURN_OUTCOMES, type CutTurn } from './cutTurn.shared.js';

export const CHAT_INPUT_KEEP_DAYS = 7;
export const CUT_TURN_ACTIONS = ['retry', 'drop'] as const;
export type CutTurnAction = typeof CUT_TURN_ACTIONS[number];

function byConversation(rows: ChatInputRow[]): Map<string, ChatInputRow[]> {
  const groups = new Map<string, ChatInputRow[]>();
  for (const row of rows) groups.set(row.conversation_id, [...(groups.get(row.conversation_id) ?? []), row]);
  return groups;
}

function markCut(rows: ChatInputRow[]) {
  const sent = rows.filter((row) => payloadOf(row).asked);
  changeInputs(rows.filter((row) => !sent.includes(row)).map((row) => row.id), { status: 'dropped' });
  const [first] = sent;
  if (!first) return;
  const question = sent.some((row) => payloadOf(row).questioned);
  const cut: CutTurn = { input_id: first.id, sender: first.sender, question };
  const card = addChat(first.project_id, 'interrupted', JSON.stringify(cut), { conversationId: first.conversation_id });
  changeInputs(sent.map((row) => row.id), { status: 'unknown', card: card?.id ?? null });
}

export function recoverChatInputs(): void {
  pruneInputs(Date.now() - CHAT_INPUT_KEEP_DAYS * DAY_MS);
  for (const rows of byConversation(startedInputs()).values()) markCut(rows);
  for (const conversationId of conversationsWithQueued()) {
    const project = getProject(getConversation(conversationId)?.project_id ?? '');
    if (project) resumeChat(project, conversationId);
  }
}

export function resolveCutTurn(projectId: string, inputId: string, action: CutTurnAction, actor: Actor): void {
  const row = inputOf(inputId);
  const project = getProject(projectId);
  if (!row || !project || row.project_id !== projectId) throw new CommandError('not_found', m().cutTurnMissing);
  if (row.status !== 'unknown') throw new CommandError('conflict', m().cutTurnDecided);
  const person = personOf(actor);
  if (person && !person.manage && person.id !== row.sender) throw new CommandError('forbidden', m().cutTurnNotYours);
  const rows = unknownInputs(row.conversation_id);
  if (action === 'retry') {
    rows.forEach((one, i) => changeInputs([one.id], { payload: JSON.stringify({ ...payloadOf(one), uuid: randomUUID(), ...(i === 0 ? { interrupted: true } : {}) }) }));
    putInputsFirst(row.conversation_id, rows.map((one) => one.id), { status: 'queued' });
  } else changeInputs(rows.map((one) => one.id), { status: 'dropped' });
  if (row.card !== null) setChatOutcome(row.card, action === 'retry' ? CUT_TURN_OUTCOMES.retried : CUT_TURN_OUTCOMES.dropped);
  resumeChat(project, row.conversation_id);
}

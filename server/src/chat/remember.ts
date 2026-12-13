import { DUCKDOCK_TOOL } from '../platform/toolServer.js';
import { z } from 'zod';
import { rememberInterval } from '../settings/config.js';
import { addChat, getConversation, getProject, saidSince, updateConversation, type Conversation } from '../db.js';
import { CommandError, define, isPerson, personOf, type PersonRef } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { when } from '../platform/lifecycle.js';
import { beforeCompaction, reviewConversation } from './chat.js';

const READS = ['memory_search', 'memory_read', 'memory_outline'];
const WRITES = ['about_person_add', 'about_person_remove', 'memory_edit_section'];
const SAVE = 'memory_save';
const KEPT_KINDS = ['decision', 'note'];

function mayUse(tool: string, input: Record<string, unknown>): boolean {
  if (!tool.startsWith(DUCKDOCK_TOOL)) return false;
  const name = tool.slice(DUCKDOCK_TOOL.length);
  if (name === SAVE) return KEPT_KINDS.includes(String(input.kind));
  return READS.includes(name) || WRITES.includes(name);
}

const REVIEW = `Stop the conversation: this message is not from the person. It starts a review of the conversation above, and you are now the keeper of what DuckDock remembers. Do not continue the work, do not answer the person, and call no tool except the memory tools named below.

Look through the conversation for facts that will still matter in a later conversation:
- about the person: how they want to be addressed and answered, their role, what they know well, their standing preferences on how work is done or reported;
- about the project: a decision with its reason, a rule, a constraint, a fact about how the project is built or run that is costly to rediscover.

Each fact goes to exactly one place:
- about the person: about_person_add, one short sentence per fact. When a fact replaces a remembered one, about_person_remove the old one first.
- about the project: first memory_search for the subject. When a page already covers it, change that page with memory_edit_section. Otherwise memory_save with kind "decision" (what was chosen and why) or kind "note".

Keep only what was said in the conversation. Do not guess traits, moods or intentions. A wish for this one piece of work is not a standing preference. Do not keep:
- the course of the conversation or what was done in it;
- what your instructions above already hold in the project memory or in the notes about the person;
- what the repository records itself;
- keys, passwords or tokens.

"Nothing to save" is an allowed answer. End with one sentence naming what you saved, or saying that there was nothing.`;

const running = new Set<string>();

async function remember(conversation: Conversation, sender?: PersonRef) {
  const project = getProject(conversation.project_id);
  if (!project || !conversation.session_id) throw new CommandError('invalid', m().nothingToRemember);
  if (running.has(conversation.id)) throw new CommandError('conflict', m().rememberRunning);
  running.add(conversation.id);
  const { last } = saidSince(conversation);
  try {
    const { saved, tokens } = await reviewConversation(project, conversation, { prompt: REVIEW, sender, mayUse });
    if (saved.length) addChat(project.id, 'system', m().remembered(saved.join('; '), tokens), { conversationId: conversation.id });
    return { saved, tokens };
  } finally {
    running.delete(conversation.id);
    if (last) updateConversation(conversation.id, { remembered: last });
  }
}

when('leadAnswered', ({ conversationId, sender }) => {
  const conversation = getConversation(conversationId);
  const interval = rememberInterval();
  if (!conversation || conversation.mode !== 'auto' || !interval || running.has(conversation.id) || saidSince(conversation).messages < interval) return;
  void remember(conversation, sender).catch(failedIn(conversation));
});

const failedIn = (conversation: Conversation) => (e: unknown) => { addChat(conversation.project_id, 'system', m().rememberFailed(e instanceof Error ? e.message : String(e)), { conversationId: conversation.id }); };
beforeCompaction(async (conversationId, sender) => {
  const conversation = getConversation(conversationId);
  if (!conversation || conversation.mode !== 'auto' || running.has(conversation.id) || !saidSince(conversation).messages) return;
  await remember(conversation, sender).catch(failedIn(conversation));
});

export const conversationRemember = define({
  name: 'conversation.remember',
  lead: 'never',
  effect: 'write',
  description: 'Review a conversation with the lead agent now and keep the standing facts said in it: about the person in their notes, about the project in the project knowledge. Answers with what was kept and what the review cost.',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor) => {
    if (!isPerson(actor)) throw new CommandError('forbidden', m().personNotesOwn);
    const conversation = getConversation(id);
    if (!conversation) throw new CommandError('not_found', m().nothingToRemember);
    return remember(conversation, personOf(actor));
  },
});

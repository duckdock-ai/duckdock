import { z } from 'zod';
import { markRead } from '../people/attention.js';
import { afterAnswer, compactChat, personConversation, sendChat, sendQueuedNow, stopChat, unqueueChat } from './chat.js';
import { answerChat, chatQuestion, dismissQuestion } from './chatQuestions.js';
import { looking } from './chatLooking.js';
import { CUT_TURN_ACTIONS, resolveCutTurn } from './chatRecovery.js';
import { askAside, asideIn } from './aside.js';
import { CommandError, define, forbiddenText, isPerson, LEAD_MODES, personOf, type Actor } from '../platform/command.js';
import { clearChat, deleteConversation, getConversation, getProject, moveConversation, openConversation, updateConversation } from '../db.js';
import { announce } from '../platform/bus.js';
import { when } from '../platform/lifecycle.js';
import { ownConversation, seenConversation } from './conversationAccess.js';
import { signedBy } from '../people/people.ee.js';
import type { Lane } from './chatQuestions.js';
import { decide } from '../tasks/decisions.js';
import { readAttached } from './chatTurn.js';
import { m } from '../platform/i18n.js';


const MAX_CONVERSATION_TITLE_CHARS = 120;

function refusing<T>(code: 'invalid' | 'conflict', work: () => T): T {
  try { return work(); }
  catch (e) {
    if (e instanceof CommandError) throw e;
    throw new CommandError(code, e instanceof Error ? e.message : String(e));
  }
}

const MAX_TRYING = 4;
function laneFor(projectId: string, actor: Actor, conversationId?: string): Lane {
  if (!conversationId) return { projectId, conversationId: personConversation(projectId, personOf(actor)).id };
  const conversation = ownConversation(conversationId, actor);
  if (conversation.project_id !== projectId) throw new CommandError('not_found', m().conversationMissing);
  return { projectId, conversationId: conversation.id };
}
const inThread = z.string().optional().describe('The conversation it is in, when it is not the open one: a thread about a task.');

export const chatSend = define({
  name: 'chat.send', lead: 'never', effect: 'write', description: 'Send a message to the lead agent of a project; it answers in the chat. Pictures, files and what was on the screen may come with it (a file a document reader reads, such as PDF or DOCX, arrives as its text), and installed plugins to try for this message (ids from standard.list) even when they are off. While the agent works the message waits in the queue and the agent reads it at its next step; after: true keeps it for the next turn without stepping into this one; now: true interrupts the turn so the agent reads it at once. request_id is chosen by the sender once per message: sending again with the same request_id and the same message adds nothing, and with another message is refused.',
  input: z.object({ project_id: z.string(), request_id: z.string().min(1), text: z.string().trim().default(''), images: z.unknown().optional(), looking: looking.optional().catch(undefined), trying: z.array(z.string()).max(MAX_TRYING).default([]), now: z.boolean().default(false), after: z.boolean().default(false) }),
  run: async (input, actor) => {
    const sender = actor.kind === 'operator' ? actor.person : undefined;
    const aside = asideIn(input.text);
    if (aside) { askAside(input.project_id, aside, sender); return; }
    const images = await readAttached(input.images);
    refusing('invalid', () => sendChat(input.project_id, input.text, { images, sender, looking: input.looking, trying: input.trying, now: input.now, after: input.after, requestId: input.request_id }));
  },
});

export const chatUnqueue = define({
  name: 'chat.unqueue', lead: 'never', effect: 'write', description: 'Take back a message that waits for the lead agent to reach it, before it is delivered. Answers with its text and pictures.',
  input: z.object({ project_id: z.string(), conversation_id: inThread, id: z.string() }),
  run: (input, actor) => {
    const taken = unqueueChat(laneFor(input.project_id, actor, input.conversation_id), input.id);
    if (taken === undefined) throw new CommandError('conflict', m().alreadyDelivered);
    return taken;
  },
});

export const chatSendNow = define({
  name: 'chat.send_now', lead: 'never', effect: 'write', description: 'Deliver a message waiting in the queue now: it goes first, and the turn the lead agent is working on is interrupted so the agent reads it at once, keeping the work done so far. Without id, the first waiting message.',
  input: z.object({ project_id: z.string(), conversation_id: inThread, id: z.string().optional() }),
  run: (input, actor) => {
    if (!sendQueuedNow(laneFor(input.project_id, actor, input.conversation_id), input.id)) throw new CommandError('conflict', m().alreadyDelivered);
  },
});

export const chatResolveUnknown = define({
  name: 'chat.resolve_unknown', lead: 'never', effect: 'write', description: 'Decide about a turn of the lead agent that a restart of DuckDock cut: retry sends its messages again first, telling the agent the earlier turn was cut so it checks what is already done; drop leaves them. Until it is decided, the messages that wait in the queue stay there. Decided by whoever sent the message or a person who manages DuckDock.',
  input: z.object({ project_id: z.string(), input_id: z.string(), action: z.enum(CUT_TURN_ACTIONS) }),
  run: (input, actor) => { resolveCutTurn(input.project_id, input.input_id, input.action, actor); },
});

export const chatCompact = define({
  name: 'chat.compact', lead: 'never', effect: 'write', description: 'Compact the open conversation now: the lead agent replaces its earlier messages with a short account of them and frees room in its context. The chat keeps every message; only what the agent holds word for word changes.',
  input: z.object({ project_id: z.string(), conversation_id: inThread }),
  run: (input, actor) => { const lane = laneFor(input.project_id, actor, input.conversation_id); refusing('conflict', () => compactChat(lane, actor.kind === 'operator' ? actor.person : undefined)); },
});

export const chatAnswer = define({
  name: 'chat.answer', lead: 'never', effect: 'write', description: 'Answer the questions the lead agent asked with choices: the text of each question to the chosen label or to your own words. A question left without an answer is passed to the agent as skipped.',
  input: z.object({ project_id: z.string(), conversation_id: inThread, id: z.string(), answers: z.record(z.string(), z.unknown()).optional() }),
  run: (input, actor) => {
    const lane = laneFor(input.project_id, actor, input.conversation_id);
    if (chatQuestion(lane.conversationId)?.id !== input.id) throw new CommandError('conflict', m().questionClosed);
    refusing('conflict', () => answerChat(lane, input.id, input.answers));
  },
});

export const chatDismiss = define({
  name: 'chat.dismiss_question', lead: 'never', effect: 'write', description: 'Put aside the questions the lead agent asked, without answering: the agent goes on by its own judgement and says what it assumed.',
  input: z.object({ project_id: z.string(), conversation_id: inThread, id: z.string() }),
  run: (input, actor) => { refusing('conflict', () => dismissQuestion(laneFor(input.project_id, actor, input.conversation_id), input.id)); },
});

export const chatDecide = define({
  name: 'chat.decide', lead: 'never', effect: 'write', description: 'Pick an option of a proposal the lead agent made in the chat. A proposal is decided once.',
  input: z.object({ project_id: z.string(), message_id: z.coerce.number().int(), option: z.coerce.number().int() }),
  run: (input, actor) => decide(input.project_id, input.message_id, input.option, actor),
});

export const chatStop = define({
  name: 'chat.stop', lead: 'never', effect: 'write', description: 'Stop the answer the lead agent of a project is writing. What it wrote so far stays in the chat, marked as stopped, and its next turn is told so. Nothing runs by itself after a stop: every message of a person still waiting in the queue goes back into that person\'s input field with its pictures, as chat.unqueue does; service messages in the queue are dropped.',
  input: z.object({ project_id: z.string(), conversation_id: inThread }),
  run: (input, actor) => { stopChat(laneFor(input.project_id, actor, input.conversation_id).conversationId); },
});

export const chatClear = define({
  name: 'chat.clear', lead: 'never', effect: 'write', description: 'Start a new conversation with the lead agent of a project. The earlier one stays in the list of conversations.',
  input: z.object({ project_id: z.string() }),
  run: (input, actor) => { stopChat(laneFor(input.project_id, actor).conversationId); clearChat(input.project_id, signedBy(personOf(actor))); },
});

export const conversationOpen = define({
  name: 'conversation.open', effect: 'write', description: 'Open an earlier conversation of a project in its chat.',
  input: z.object({ project_id: z.string(), id: z.string() }),
  run: (input, actor) => {
    if (seenConversation(input.id, actor)?.project_id !== input.project_id) throw new CommandError('not_found', m().conversationMissing);
    return openConversation(input.project_id, signedBy(personOf(actor)), input.id);
  },
});

export const conversationUpdate = define({
  name: 'conversation.update', effect: 'write', description: 'Change a conversation of the person: rename it, put it into the archive and take it back, share it with everyone in the project or keep it to themselves (shared), or set how much the lead agent may do in it (mode): read — Discuss, it reads and proposes; ask — Plan, it proposes every change as a draft; auto — Do, it works on its own and asks only before what removes something or belongs to the person. Only the person whose conversation it is changes it.',
  input: z.object({ id: z.string(), mode: z.enum(LEAD_MODES).optional(), title: z.string().transform((s) => s.trim().slice(0, MAX_CONVERSATION_TITLE_CHARS)).optional(), archived: z.boolean().optional(), shared: z.boolean().optional() }),
  run: (input, actor) => {
    if ((input.mode !== undefined || input.shared !== undefined) && !isPerson(actor)) throw new CommandError('forbidden', forbiddenText());
    ownConversation(input.id, actor);
    updateConversation(input.id, { ...(input.title === undefined ? {} : { title: input.title }), ...(input.archived === undefined ? {} : { archived: input.archived ? 1 : 0 }), ...(input.mode === undefined ? {} : { mode: input.mode }), ...(input.shared === undefined ? {} : { shared: input.shared ? 1 : 0 }) });
  },
});

const CONVERSATIONS_TABLE = 'conversations';
const inProject = (fields: Record<string, unknown> | null): string[] => (typeof fields?.project_id === 'string' ? [fields.project_id] : []);
when('rowsPutBack', ({ table, rows }) => {
  if (table !== CONVERSATIONS_TABLE) return;
  for (const row of rows) {
    const person = getConversation(String(row.key.id))?.person_id;
    for (const projectId of new Set([...inProject(row.before), ...inProject(row.after)])) {
      announce({ type: 'conversations', project_id: projectId });
      if (person) announce({ type: 'chat_cleared', project_id: projectId, person });
    }
  }
});

const CONVERSATION_MOVE = 'conversation.move';
export const conversationMove = define({
  name: CONVERSATION_MOVE, effect: 'write', description: 'Move a conversation of the person to another project, when it turned out to be about that project: its messages, its waiting messages and its goal go with it, and it becomes the person\'s open conversation there. The lead agent of that project goes on with the earlier messages carried over. When the lead agent is answering in it, the move happens as soon as that answer ends. A thread about a task stays with its task. Answers when the move happened: now or after the current answer.',
  input: z.object({ id: z.string().describe('The conversation to move.'), project_id: z.string().describe('The project to move it to: its id.') }),
  run: (input, actor) => {
    const conversation = ownConversation(input.id, actor);
    if (conversation.task_id) throw new CommandError('invalid', m().threadStaysWithTask);
    const target = getProject(input.project_id);
    if (!target) throw new CommandError('not_found', m().projectMissing);
    if (target.id === conversation.project_id) return { moved: 'now' as const, project_id: target.id };
    if (afterAnswer(conversation.id, { command: CONVERSATION_MOVE, input, actor })) return { moved: 'after' as const, project_id: target.id };
    if (moveConversation(conversation.id, target.id)) openConversation(target.id, signedBy(personOf(actor)), conversation.id);
    return { moved: 'now' as const, project_id: target.id };
  },
  action: (_input, output) => { const target = output.moved === 'now' ? getProject(output.project_id) : undefined; return target ? m().changes.movedTo(target.name) : null; },
});

export const conversationDelete = define({
  name: 'conversation.delete', effect: 'destructive', description: 'Delete a conversation with all its messages. This cannot be undone.',
  input: z.object({ id: z.string() }),
  run: (input, actor) => {
    ownConversation(input.id, actor);
    stopChat(input.id);
    deleteConversation(input.id);
  },
});

export const noticeRead = define({
  name: 'notice.read', effect: 'write', description: 'Mark notices as read: the given ones, or every notice of a project, or all of them.',
  input: z.object({
    ids: z.array(z.unknown()).transform((ids) => ids.filter((x): x is number => Number.isInteger(x))).nullable().catch(null),
    project_id: z.string().nullable().catch(null),
  }),
  run: (input) => { markRead(input.ids, input.project_id); },
});

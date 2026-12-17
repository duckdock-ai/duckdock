import { runtimes } from '../agents/adapters/index.js';
import { z } from 'zod';
import { branchConversation, chatLineIn, listChat, listConversations, getProject, openConversation, promptAfter, updateConversation, type ChatMessage, type Conversation, type Project } from '../db.js';
import { announce } from '../platform/bus.js';
import { CommandError, define, personOf, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { chatBusy, personConversation, sendChat } from './chat.js';
import { signedBy } from '../people/people.ee.js';
import { attachedNamed } from './chatTurn.js';
import { readJson } from '../platform/stored.js';

const place = z.object({ project_id: z.string(), message_id: z.coerce.number().int() });
const outOfReach = () => new CommandError('conflict', m().lineOutOfReach);
const historyOf = (conversation: Conversation) => runtimes[conversation.session_runtime]?.history;
const chainOf = async (project: Project, conversation: Conversation, sessionId: string): Promise<string[]> => (await historyOf(conversation)?.chain(sessionId, project.repo_path)) ?? [];
const imagesOf = (line: ChatMessage): string[] => readJson(line.images, z.array(z.string()), []);

function quiet(projectId: string, actor: Actor): { project: Project; conversation: Conversation; person: string } {
  const project = getProject(projectId);
  if (!project) throw new CommandError('not_found', m().chatNoProject);
  const conversation = personConversation(projectId, personOf(actor));
  if (chatBusy(conversation.id)) throw new CommandError('conflict', m().chatBusyNow);
  return { project, conversation, person: signedBy(personOf(actor)) };
}

function lineAt(conversation: Conversation, id: number): ChatMessage {
  const line = chatLineIn(conversation.id, id);
  if (!line || (line.role !== 'user' && line.role !== 'agent')) throw new CommandError('not_found', m().lineMissing);
  return line;
}

async function cutBefore(project: Project, conversation: Conversation, prompt: ChatMessage): Promise<{ kept: string[]; last: string | null }> {
  if (!conversation.session_id || !prompt.uuid) throw outOfReach();
  const chain = await chainOf(project, conversation, conversation.session_id);
  const at = chain.indexOf(prompt.uuid);
  if (at < 0) throw outOfReach();
  return { kept: chain.slice(0, at), last: chain[at - 1] ?? null };
}

export const chatRewind = define({
  name: 'chat.rewind', lead: 'never', effect: 'write', description: 'Go back to an earlier message of the person in the open conversation: the message and everything after it leave the conversation, and its text comes back to be changed and sent again. What the lead agent has already done outside the conversation stays done. Until the next message is sent, chat.restore brings the conversation back.',
  input: place,
  run: async (input, actor) => {
    const { project, conversation, person } = quiet(input.project_id, actor);
    const line = lineAt(conversation, input.message_id);
    if (line.role !== 'user') throw outOfReach();
    const { last } = await cutBefore(project, conversation, line);
    updateConversation(conversation.id, { rewound: line.id, resume_at: last });
    announce({ type: 'chat_cleared', project_id: project.id, person });
    return { text: line.text, images: imagesOf(line) };
  },
});

export const chatRestore = define({
  name: 'chat.restore', lead: 'never', effect: 'write', description: 'Bring back the messages a rewind took out of the open conversation, if nothing was sent after it.',
  input: z.object({ project_id: z.string() }),
  run: (input, actor) => {
    const { project, conversation, person } = quiet(input.project_id, actor);
    updateConversation(conversation.id, { rewound: 0, resume_at: null });
    announce({ type: 'chat_cleared', project_id: project.id, person });
  },
});

async function forkedSession(project: Project, conversation: Conversation, cut: ChatMessage | undefined, title: string) {
  const uuids = new Map<string, string>();
  const history = historyOf(conversation);
  if (!conversation.session_id || !history) return { session: null, uuids };
  const chain = await chainOf(project, conversation, conversation.session_id);
  const kept = cut ? (await cutBefore(project, conversation, cut)).kept : chain;
  if (!kept.length) return { session: null, uuids };
  const forked = await history.fork(conversation.session_id, project.repo_path, title, cut ? kept.at(-1) ?? null : null);
  const copy = await chainOf(project, conversation, forked);
  if (copy.length === kept.length) kept.forEach((uuid, i) => uuids.set(uuid, copy[i] ?? ''));
  return { session: forked, uuids };
}

export const conversationFork = define({
  name: 'conversation.fork', lead: 'never', effect: 'write', description: 'Branch the open conversation into a new one. From a message of the person: the new conversation holds everything before it, and its text comes back to be sent differently. From an answer of the lead agent: the new conversation holds everything up to the next message of the person. The original conversation stays as it is; the new one opens.',
  input: place,
  run: async (input, actor) => {
    const { project, conversation, person } = quiet(input.project_id, actor);
    const line = lineAt(conversation, input.message_id);
    const cut = line.role === 'user' ? line : promptAfter(conversation.id, line.id);
    const base = m().forkBase(conversation.title);
    const branches = listConversations(project.id, person).filter((c) => c.title !== base && m().forkBase(c.title) === base).length;
    const title = m().forkTitle(base, branches + 1);
    const { session, uuids } = await forkedSession(project, conversation, cut, title);
    const branch = branchConversation(conversation, { person, title, session_id: session, session_runtime: session ? conversation.session_runtime : '', before: cut?.id ?? null, uuids });
    openConversation(project.id, person, branch.id);
    return { id: branch.id, text: line.role === 'user' ? line.text : '', images: line.role === 'user' ? imagesOf(line) : [] };
  },
});

async function retryPoint(project: Project, conversation: Conversation, prompt: ChatMessage): Promise<string | null> {
  if (!conversation.session_id || !prompt.uuid) return null;
  const chain = await chainOf(project, conversation, conversation.session_id);
  const at = chain.indexOf(prompt.uuid);
  return at < 0 ? (chain.at(-1) ?? null) : (chain[at - 1] ?? null);
}

export const chatRetry = define({
  name: 'chat.retry', lead: 'never', effect: 'write', description: 'Ask the lead agent again with the last message of the person in the open conversation, after its answer failed: what came after that message leaves the conversation and the message is sent again as it was, with its pictures.',
  input: z.object({ project_id: z.string() }),
  run: async (input, actor) => {
    const { project, conversation, person } = quiet(input.project_id, actor);
    const prompt = listChat(conversation.id).findLast((line) => line.role === 'user' && line.uuid);
    if (!prompt) throw new CommandError('conflict', m().nothingToRetry);
    updateConversation(conversation.id, { rewound: prompt.id, resume_at: await retryPoint(project, conversation, prompt) });
    sendChat(project.id, prompt.text, { images: attachedNamed(imagesOf(prompt)), sender: actor.kind === 'operator' ? actor.person : undefined, conversationId: conversation.id });
    announce({ type: 'chat_cleared', project_id: project.id, person });
  },
});

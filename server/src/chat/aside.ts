import { z } from 'zod';
import { getConversation, getProject, newId } from '../db.js';
import { announce } from '../platform/bus.js';
import { CommandError, define, personOf, type PersonRef } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { personConversation, sideAnswer } from './chat.js';

export interface Aside { id: string; question: string; answer: string; state: 'asking' | 'answered' | 'failed'; at: number }
const MAX_ASIDES = 5;
const ASIDE = /^\/(?:btw|aside)\s+([\s\S]+)$/;
const asides = new Map<string, Aside[]>();

export const asideIn = (message: string) => ASIDE.exec(message.trim())?.[1]?.trim();
export const asidesOf = (conversationId: string) => asides.get(conversationId) ?? [];
const changed = (projectId: string, conversationId: string) => announce({ type: 'chat_aside', project_id: projectId, conversation_id: conversationId });

export function askAside(projectId: string, question: string, sender?: PersonRef): Aside {
  const project = getProject(projectId);
  if (!project) throw new CommandError('not_found', m().chatNoProject);
  const conversation = personConversation(projectId, sender);
  const aside: Aside = { id: newId(), question, answer: '', state: 'asking', at: Date.now() };
  asides.set(conversation.id, [...(asides.get(conversation.id) ?? []), aside].slice(-MAX_ASIDES));
  changed(projectId, conversation.id);
  void sideAnswer(project, getConversation(conversation.id) ?? conversation, question, sender)
    .then((answer) => { aside.answer = answer; aside.state = 'answered'; })
    .catch((e: unknown) => { aside.answer = e instanceof Error ? e.message : String(e); aside.state = 'failed'; })
    .finally(() => changed(projectId, conversation.id));
  return aside;
}

export const chatAside = define({
  name: 'chat.aside', lead: 'never', effect: 'write', description: 'Ask the lead agent a side question about the open conversation. It answers from what the conversation already holds, without tools, and neither the question nor the answer enters the conversation. It can be asked while the agent works.',
  input: z.object({ project_id: z.string(), text: z.string().trim().min(1) }),
  run: (input, actor) => askAside(input.project_id, input.text, actor.kind === 'operator' ? actor.person : undefined),
});

export const chatAsideDismiss = define({
  name: 'chat.aside_dismiss', lead: 'never', effect: 'write', description: 'Put away the answer to a side question.',
  input: z.object({ project_id: z.string(), id: z.string() }),
  run: (input, actor) => {
    const conversation = personConversation(input.project_id, personOf(actor));
    asides.set(conversation.id, (asides.get(conversation.id) ?? []).filter((aside) => aside.id !== input.id));
    changed(input.project_id, conversation.id);
  },
});

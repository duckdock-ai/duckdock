import { z } from 'zod';
import { currentConversation, getProject, newId } from '../db.js';
import { announce } from '../platform/bus.js';
import { CommandError, define, type PersonRef } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { sideAnswer } from './chat.js';

export interface Aside { id: string; question: string; answer: string; state: 'asking' | 'answered' | 'failed'; at: number }
const MAX_ASIDES = 5;
const ASIDE = /^\/(?:btw|aside)\s+([\s\S]+)$/;
const asides = new Map<string, Aside[]>();

export const asideIn = (message: string) => ASIDE.exec(message.trim())?.[1]?.trim();
export const asidesOf = (projectId: string) => asides.get(currentConversation(projectId).id) ?? [];
const changed = (projectId: string) => announce({ type: 'chat_aside', project_id: projectId });

export function askAside(projectId: string, question: string, sender?: PersonRef): Aside {
  const project = getProject(projectId);
  if (!project) throw new CommandError('not_found', m().chatNoProject);
  const conversation = currentConversation(projectId);
  const aside: Aside = { id: newId(), question, answer: '', state: 'asking', at: Date.now() };
  asides.set(conversation.id, [...(asides.get(conversation.id) ?? []), aside].slice(-MAX_ASIDES));
  changed(projectId);
  void sideAnswer(project, question, sender)
    .then((answer) => { aside.answer = answer; aside.state = 'answered'; })
    .catch((e: unknown) => { aside.answer = e instanceof Error ? e.message : String(e); aside.state = 'failed'; })
    .finally(() => changed(projectId));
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
  run: (input) => {
    const conversation = currentConversation(input.project_id);
    asides.set(conversation.id, (asides.get(conversation.id) ?? []).filter((aside) => aside.id !== input.id));
    changed(input.project_id);
  },
});

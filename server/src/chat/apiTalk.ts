import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getAgent, getProject, getTask, listAgents, listProjects, type Status } from '../db.js';
import { onAnnounced } from '../platform/bus.js';
import { CommandError, personOf, run, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { taskCreate } from '../tasks/taskCommands.js';
import { chatBusy, chatHeld, personConversation } from './chat.js';
import { chatSend, chatStop } from './chatCommands.js';
import { replyPieces } from './replyPieces.js';

const LEAD = 'lead';
const AGENT = 'agent';
const MAX_TITLE_CHARS = 120;
const AT_WORK: Status[] = ['ready', 'running'];
const Failure = z.object({ detail: z.string() });

export type Target = { kind: 'lead'; projectId: string } | { kind: 'agent'; projectId: string; agentId: string };
export interface Listener { piece: (text: string) => void; signal: AbortSignal }

export function apiModels(): string[] {
  const agents = listAgents();
  return listProjects().flatMap((project) => [`${LEAD}/${project.id}`, ...agents.map((agent) => `${AGENT}/${project.id}/${agent.id}`)]);
}

const projectNamed = (ref: string) => getProject(ref) ?? listProjects().find((project) => project.name === ref);
const agentNamed = (ref: string) => getAgent(ref) ?? listAgents().find((agent) => agent.name === ref);

export function targetOf(model: string): Target {
  const [kind, projectRef = '', agentRef = '', ...rest] = model.split('/');
  const project = projectNamed(projectRef);
  const agent = kind === AGENT && project && !rest.length ? agentNamed(agentRef) : undefined;
  if (kind === LEAD && project && !agentRef) return { kind: 'lead', projectId: project.id };
  if (project && agent) return { kind: 'agent', projectId: project.id, agentId: agent.id };
  throw new CommandError('not_found', m().apiModelUnknown(model));
}

export function talkTo(target: Target, text: string, actor: Actor, listener: Listener): Promise<string> {
  return target.kind === 'lead' ? toLead(target.projectId, text, actor, listener) : toAgent(target, text, actor, listener);
}

async function toLead(projectId: string, text: string, actor: Actor, listener: Listener): Promise<string> {
  const conversationId = personConversation(projectId, personOf(actor)).id;
  if (chatBusy(conversationId) || chatHeld(conversationId)) throw new CommandError('conflict', m().apiLeadBusy);
  const reply = replyPieces();
  let failure = '';
  let finish = () => {};
  const finished = new Promise<void>((resolve) => { finish = resolve; });
  const stop = onAnnounced({
    chat_draft: (event) => { if (event.conversation_id === conversationId) reply.drafted(event.parts).forEach(listener.piece); },
    chat: ({ message }) => {
      if (message.conversation_id !== conversationId) return;
      if (message.role === 'agent') reply.said(message.text).forEach(listener.piece);
      else if (message.role === 'failure') failure = readJson(message.text, Failure, { detail: message.text }).detail;
    },
    chat_busy: (event) => { if (event.conversation_id === conversationId && !event.busy) finish(); },
  });
  const cut = () => { if (chatBusy(conversationId)) run(chatStop, { project_id: projectId }, actor); };
  try {
    await run(chatSend, { project_id: projectId, request_id: randomUUID(), text }, actor);
    if (!chatBusy(conversationId)) finish();
    listener.signal.addEventListener('abort', cut, { once: true });
    await finished;
  } finally {
    stop();
    listener.signal.removeEventListener('abort', cut);
  }
  const whole = reply.whole();
  if (!whole && failure) throw new Error(failure);
  return whole;
}

async function toAgent(target: Extract<Target, { kind: 'agent' }>, text: string, actor: Actor, listener: Listener): Promise<string> {
  const reply = replyPieces();
  const title = (text.split('\n').find((line) => line.trim()) ?? text).trim().slice(0, MAX_TITLE_CHARS);
  let taskId = '';
  let finish = () => {};
  const finished = new Promise<void>((resolve) => { finish = resolve; });
  const stop = onAnnounced({
    event: ({ event }) => { if (event.task_id === taskId && event.kind === AGENT) reply.said(event.text).forEach(listener.piece); },
    task: ({ task }) => { if (task.id === taskId && !AT_WORK.includes(task.status)) finish(); },
    task_deleted: ({ id }) => { if (id === taskId) finish(); },
  });
  try {
    taskId = run(taskCreate, { project_id: target.projectId, title, description: text, agent_id: target.agentId, start: true }, actor).id;
    const now = getTask(taskId);
    if (!now || !AT_WORK.includes(now.status)) finish();
    await finished;
  } finally { stop(); }
  const ended = getTask(taskId);
  const closing = reply.said(ended ? m().apiTaskEnded(ended.title, m().statusNames[ended.status]) : m().apiTaskGone(title));
  closing.forEach(listener.piece);
  return reply.whole();
}

import { askService } from '../agents/ask.js';
import { estimate, KEEP_RECENT_TOKENS, keptFrom, SUMMARY_SYSTEM, summaryAsk, transcriptText } from '../agents/adapters/duckdock/compaction.js';
import { textOf, type Message } from '../agents/adapters/duckdock/transcript.js';
import { conversationLines, RUN_KIND, type ChatMessage, type Conversation, type Project } from '../db.js';
import { m } from '../platform/i18n.js';
import { serviceRun } from '../settings/config.js';
import type { LeadPlace } from './leadSetup.js';

const SUMMARY_AGENT = 'Lead';

export class SessionGone extends Error {}

export const sessionMovedAway = (conversation: Pick<Conversation, 'session_id' | 'session_runtime' | 'session_connection'>, place: LeadPlace): boolean =>
  !!conversation.session_id && (conversation.session_runtime !== place.runtime.id || (!!conversation.session_connection && conversation.session_connection !== place.connection.id));

export const historyLeftBehind = (conversation: Pick<Conversation, 'id' | 'session_id'>): boolean => !conversation.session_id && conversationLines(conversation.id).some((line) => line.role === 'agent');

const messageOf = (line: ChatMessage): Message => ({ role: line.role === 'agent' ? 'assistant' : 'user', parts: [{ type: 'text', text: line.text }] });

function saidBefore(conversationId: string): Message[] {
  const lines = conversationLines(conversationId);
  return lines.slice(0, lines.findLastIndex((line) => line.role === 'agent') + 1).map(messageOf);
}

interface Carrying { project: Project; conversation: Conversation; place: LeadPlace; person?: string | undefined }
export async function carriedHistory({ project, conversation, place, person }: Carrying): Promise<string> {
  const said = saidBefore(conversation.id);
  if (!said.length) return m().leadCarried('', '');
  const from = estimate(said) > KEEP_RECENT_TOKENS ? keptFrom(said, KEEP_RECENT_TOKENS) : 0;
  const [head, ...rest] = said;
  const middle = rest.slice(0, Math.max(0, from - 1));
  if (!head || !middle.length) return m().leadCarried('', transcriptText(said));
  const run = serviceRun('compaction', { model: place.model, connectionId: place.connection.id });
  const summary = await askService({ kind: RUN_KIND.lead, agent: SUMMARY_AGENT, projectId: project.id, person }, { system: SUMMARY_SYSTEM, prompt: textOf(summaryAsk(head, middle)), model: run.model, connectionId: run.connectionId });
  return m().leadCarried(summary.text, transcriptText(said.slice(from)));
}

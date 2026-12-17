import { type Conversation } from '../db.js';
import { leadMailbox, takeDecided } from '../people/attention.js';
import { m } from '../platform/i18n.js';
import { changedContext } from './turnContext.js';

const MAILBOX_LINES = 5;

export function mailbox(projectId: string, conversation: Pick<Conversation, 'id' | 'session_id' | 'resume_at'>): string[] {
  const lines = Object.fromEntries(leadMailbox(projectId).map((n) => [`notice:${n.id}`, m().mailboxLine(n.task_id ?? '', n.title, m().noticeKinds[n.kind] ?? n.kind)]));
  const fresh = [...takeDecided(conversation.id).map((line) => `- ${line}`), ...changedContext(conversation, lines)];
  return fresh.length ? [m().leadMailbox(fresh.slice(0, MAILBOX_LINES).join('\n'), Math.max(0, fresh.length - MAILBOX_LINES))] : [];
}

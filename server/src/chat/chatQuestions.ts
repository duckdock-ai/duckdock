import type { ChatQuestion } from './question.shared.js';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { announce } from '../platform/bus.js';
import { m } from '../platform/i18n.js';
import { noteQuestion } from './chatInputs.js';

const MAX_ANSWER_CHARS = 2000;
const QUESTION_ID_CHARS = 8;
type Unanswered = 'stopped' | 'dismissed' | 'replaced';
interface Reply { answers: Record<string, string> | null; why?: Unanswered }
export interface Lane { projectId: string; conversationId: string }
const asked = new Map<string, { question: ChatQuestion; settle: (reply: Reply) => void }>();
export const asks = (conversationId: string): boolean => asked.has(conversationId);
export const chatQuestion = (conversationId: string) => asked.get(conversationId)?.question ?? null;
export function settleQuestion(lane: Lane, reply: Reply) {
  const open = asked.get(lane.conversationId);
  if (!open) return;
  asked.delete(lane.conversationId);
  announce({ type: 'chat_question', project_id: lane.projectId, conversation_id: lane.conversationId, question: null });
  open.settle(reply);
}
export function answerChat(lane: Lane, id: string, raw: unknown) {
  const open = asked.get(lane.conversationId);
  if (!open || open.question.id !== id) throw new Error('This question is no longer open.');
  const given = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const answers: Record<string, string> = {};
  for (const q of open.question.questions) {
    answers[q.question] = String(given[q.question] ?? '').trim().slice(0, MAX_ANSWER_CHARS);
  }
  if (Object.values(answers).every((value) => !value)) { settleQuestion(lane, { answers: null, why: 'dismissed' }); return; }
  settleQuestion(lane, { answers: Object.fromEntries(Object.entries(answers).map(([question, value]) => [question, value || m().questionSkipped])) });
}
export function dismissQuestion(lane: Lane, id: string) {
  if (asked.get(lane.conversationId)?.question.id !== id) throw new Error(m().questionClosed);
  settleQuestion(lane, { answers: null, why: 'dismissed' });
}
const MAX_QUESTIONS = 4;
const MAX_OPTIONS = 6;
const askedText = z.unknown().transform((v) => (typeof v === 'string' ? v : '')).catch('');
const askedOption = z.object({ label: askedText, description: askedText }).catch({ label: '', description: '' });
const askedQuestions = z.array(z.object({
  question: askedText, header: askedText, multiSelect: z.unknown().transform((v) => v === true).catch(false), options: z.array(askedOption).catch([]),
}).catch({ question: '', header: '', multiSelect: false, options: [] })).catch([]);
export function asking(lane: Lane, input: Record<string, unknown>, signal: AbortSignal, reason?: ChatQuestion['reason']): Promise<Reply> {
  const list = askedQuestions.parse(input.questions);
  const question: ChatQuestion = {
    id: randomUUID().slice(0, QUESTION_ID_CHARS),
    questions: list.slice(0, MAX_QUESTIONS).map((q) => ({ ...q, options: q.options.slice(0, MAX_OPTIONS) })).filter((q) => q.question),
    ...(reason ? { reason } : {}),
  };
  if (!question.questions.length) return Promise.resolve({ answers: null, why: 'stopped' });
  return new Promise((resolve) => {
    asked.set(lane.conversationId, { question, settle: resolve });
    noteQuestion(lane.conversationId);
    signal.addEventListener('abort', () => settleQuestion(lane, { answers: null, why: 'stopped' }), { once: true });
    announce({ type: 'chat_question', project_id: lane.projectId, conversation_id: lane.conversationId, question });
  });
}

import type { ContextFilled } from '../agents/adapters/types.js';
import { z } from 'zod';
import { updateConversation, type Conversation } from '../db.js';
import { readJson } from '../platform/stored.js';

const contextPart = z.object({ id: z.string(), name: z.string(), tokens: z.number(), kind: z.string() });
const contextFill = z.object({ total: z.number(), max: z.number(), percentage: z.number(), model: z.string(), parts: z.array(contextPart), at: z.number() });
export type ContextPart = z.infer<typeof contextPart>;
export type ContextFill = z.infer<typeof contextFill>;

const PERCENT = 100;
export function measureContext(conversation: Conversation, usage: ContextFilled, window: 'reported' | 'kept'): void {
  const before = contextOf(conversation);
  const max = window === 'kept' && before ? before.max : usage.max;
  const fill: ContextFill = { total: usage.total, max, percentage: Math.round((usage.total / max) * PERCENT), model: usage.model, at: Date.now(), parts: usage.parts };
  updateConversation(conversation.id, { context: JSON.stringify(fill) });
}

export function contextOf(conversation: Conversation): ContextFill | null {
  if (!conversation.context || !conversation.session_id) return null;
  return readJson(conversation.context, contextFill) ?? null;
}

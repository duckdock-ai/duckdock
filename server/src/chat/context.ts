import type { Query } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { updateConversation, type Conversation } from '../db.js';
import { readJson } from '../platform/stored.js';

const contextPart = z.object({ id: z.string(), name: z.string(), tokens: z.number(), kind: z.string() });
const contextFill = z.object({ total: z.number(), max: z.number(), percentage: z.number(), model: z.string(), parts: z.array(contextPart), at: z.number() });
export type ContextPart = z.infer<typeof contextPart>;
export type ContextFill = z.infer<typeof contextFill>;

const PERCENT = 100;
export async function measureContext(conversation: Conversation, lead: Query, window: 'reported' | 'kept'): Promise<void> {
  const usage = await lead.getContextUsage({ detail: 'summary' }).catch(() => undefined);
  if (!usage) return;
  const before = contextOf(conversation);
  const max = window === 'kept' && before ? before.max : usage.maxTokens;
  const fill: ContextFill = {
    total: usage.totalTokens, max, percentage: Math.round((usage.totalTokens / max) * PERCENT), model: usage.model, at: Date.now(),
    parts: usage.categories.filter((part) => part.tokens > 0 && part.kind !== 'deferred').map((part) => ({ id: part.id ?? '', name: part.name, tokens: part.tokens, kind: part.kind })),
  };
  updateConversation(conversation.id, { context: JSON.stringify(fill) });
}

export function contextOf(conversation: Conversation): ContextFill | null {
  if (!conversation.context || !conversation.session_id) return null;
  return readJson(conversation.context, contextFill) ?? null;
}

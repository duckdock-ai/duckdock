import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { Billed } from '../../shapes/tokens.shared.js';
import type { SubagentSpend } from '../runSpend.js';
import type { AgentEvent } from './types.js';

export const SUBAGENT_TOOL = 'Agent';
const DEFAULT_SUBAGENT = 'general-purpose';

interface Usage { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null; cache_creation?: { ephemeral_1h_input_tokens: number } | null }
interface Tally { id: string; agent: string; model: string; messages: Map<string, Billed>; calls: Set<string>; tools: number; ms: number; started: number; done: boolean }

const billedOf = (usage: Usage): Billed => {
  const read = usage.cache_read_input_tokens ?? 0;
  const written = usage.cache_creation_input_tokens ?? 0;
  return { tokens_in: usage.input_tokens + read + written, tokens_out: usage.output_tokens, cache_read: read, cache_write: written, cache_write_hour: usage.cache_creation?.ephemeral_1h_input_tokens ?? 0 };
};
const sum = (all: Billed[]): Billed => all.reduce<Billed>((a, b) => ({ tokens_in: a.tokens_in + b.tokens_in, tokens_out: a.tokens_out + b.tokens_out, cache_read: (a.cache_read ?? 0) + (b.cache_read ?? 0), cache_write: (a.cache_write ?? 0) + (b.cache_write ?? 0), cache_write_hour: (a.cache_write_hour ?? 0) + (b.cache_write_hour ?? 0) }), { tokens_in: 0, tokens_out: 0 });
const typeOf = (input: unknown): string => (input && typeof input === 'object' && 'subagent_type' in input && typeof input.subagent_type === 'string' ? input.subagent_type : DEFAULT_SUBAGENT);
const finishedOf = (result: unknown): { ms: number; tools: number } | null => {
  if (!result || typeof result !== 'object' || !('status' in result) || result.status !== 'completed') return null;
  const ms = 'totalDurationMs' in result && typeof result.totalDurationMs === 'number' ? result.totalDurationMs : 0;
  const tools = 'totalToolUseCount' in result && typeof result.totalToolUseCount === 'number' ? result.totalToolUseCount : 0;
  return { ms, tools };
};

export function subagentMeter(now: () => number = Date.now) {
  const tallies = new Map<string, Tally>();
  const tallyOf = (id: string, agent = DEFAULT_SUBAGENT): Tally => {
    const known = tallies.get(id);
    if (known) return known;
    const fresh: Tally = { id, agent, model: '', messages: new Map(), calls: new Set(), tools: 0, ms: 0, started: now(), done: false };
    tallies.set(id, fresh);
    return fresh;
  };
  const shown = (t: Tally): AgentEvent => ({ type: 'subagent', spend: { id: t.id, agent: t.agent, model: t.model, spent: sum([...t.messages.values()]), tools: t.tools, ms: t.ms || now() - t.started, done: t.done } satisfies SubagentSpend });
  const ended = (t: Tally, ms: number, tools: number): AgentEvent[] => {
    if (t.done) return [];
    t.done = true;
    t.ms = ms || now() - t.started;
    t.tools = Math.max(t.tools, tools);
    return [shown(t)];
  };
  const started = (msg: Extract<SDKMessage, { type: 'assistant' }>): AgentEvent[] => {
    for (const block of msg.message.content) if (block.type === 'tool_use' && block.name === SUBAGENT_TOOL) tallyOf(block.id, typeOf(block.input));
    return [];
  };
  const said = (parent: string, msg: Extract<SDKMessage, { type: 'assistant' }>): AgentEvent[] => {
    const t = tallyOf(parent);
    t.model = msg.message.model || t.model;
    t.messages.set(msg.message.id, billedOf(msg.message.usage));
    for (const block of msg.message.content) if (block.type === 'tool_use') t.calls.add(block.id);
    t.tools = Math.max(t.tools, t.calls.size);
    return [shown(t)];
  };
  const known = (id: string | undefined): Tally | undefined => (id ? tallies.get(id) : undefined);
  const system = (msg: Extract<SDKMessage, { type: 'system' }>): AgentEvent[] => {
    if (msg.subtype === 'task_progress') {
      const t = known(msg.tool_use_id);
      if (!t) return [];
      t.tools = Math.max(t.tools, msg.usage.tool_uses);
      return [shown(t)];
    }
    if (msg.subtype !== 'task_notification') return [];
    const t = known(msg.tool_use_id);
    return t ? ended(t, msg.usage?.duration_ms ?? 0, msg.usage?.tool_uses ?? 0) : [];
  };
  const answered = (msg: Extract<SDKMessage, { type: 'user' }>): AgentEvent[] => {
    const done = finishedOf(msg.tool_use_result);
    if (!done || !Array.isArray(msg.message.content)) return [];
    return msg.message.content.flatMap((block) => { const t = block.type === 'tool_result' ? known(block.tool_use_id) : undefined; return t ? ended(t, done.ms, done.tools) : []; });
  };
  return {
    take(msg: SDKMessage): AgentEvent[] {
      if (msg.type === 'assistant') return msg.parent_tool_use_id ? said(msg.parent_tool_use_id, msg) : started(msg);
      if (msg.type === 'system') return system(msg);
      if (msg.type === 'user' && !msg.parent_tool_use_id) return answered(msg);
      return [];
    },
  };
}

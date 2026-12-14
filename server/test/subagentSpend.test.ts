import { expect, test } from 'bun:test';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { subagentMeter } from '../src/agents/adapters/claudeSubagents.js';
import { runSpend, type SubagentSpend } from '../src/agents/runSpend.js';
import { billedPulse } from '../src/agents/pulse.js';
import { pricedOf, REFERENCE_MODEL } from '../src/agents/prices.js';
import { addSpent } from '../src/shapes/tokens.shared.js';

const AGENT_CALL = 'toolu_agent';
const usage = (written: number, read: number, out: number) => ({ input_tokens: 2, cache_creation_input_tokens: written, cache_read_input_tokens: read, cache_creation: { ephemeral_5m_input_tokens: written, ephemeral_1h_input_tokens: 0 }, output_tokens: out });
const lead = { type: 'assistant', parent_tool_use_id: null, message: { id: 'm0', model: REFERENCE_MODEL, content: [{ type: 'tool_use', id: AGENT_CALL, name: 'Agent', input: { subagent_type: 'Explore', prompt: 'look' } }], usage: usage(0, 0, 0) } } as unknown as SDKMessage;
const sub = (id: string, written: number, read: number, out: number, tool?: string) => ({ type: 'assistant', parent_tool_use_id: AGENT_CALL, message: { id, model: 'claude-haiku-5-5', content: tool ? [{ type: 'tool_use', id: tool, name: 'Read', input: {} }] : [{ type: 'text', text: 'done' }], usage: usage(written, read, out) } }) as unknown as SDKMessage;
const answered = { type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: AGENT_CALL, content: 'hello' }] }, tool_use_result: { status: 'completed', totalDurationMs: 1_234, totalToolUseCount: 1 } } as unknown as SDKMessage;
const spendsOf = (events: ReturnType<ReturnType<typeof subagentMeter>['take']>): SubagentSpend[] => events.flatMap((e) => (e.type === 'subagent' ? [e.spend] : []));

test('the tokens of a sub-agent are counted from its own messages, once per message, with its own model, and it ends once', () => {
  const meter = subagentMeter(() => 0);
  expect(meter.take(lead)).toEqual([]);
  meter.take(sub('s1', 12_072, 0, 16, 'r1'));
  meter.take(sub('s2', 2_090, 12_072, 4));
  const last = spendsOf(meter.take(sub('s2', 2_090, 12_072, 4))).at(-1);
  expect(last).toMatchObject({ id: AGENT_CALL, agent: 'Explore', model: 'claude-haiku-5-5', tools: 1, done: false });
  expect(last?.spent).toEqual({ tokens_in: 2 + 12_072 + 2 + 2_090 + 12_072, tokens_out: 20, cache_read: 12_072, cache_write: 14_162, cache_write_hour: 0 });
  const ended = spendsOf(meter.take(answered));
  expect(ended).toHaveLength(1);
  expect(ended[0]).toMatchObject({ done: true, ms: 1_234, tools: 1 });
  expect(spendsOf(meter.take(answered))).toEqual([]);
});

test('a run is priced as its own model plus each sub-agent at the price of the model it ran on', () => {
  const spend = runSpend(REFERENCE_MODEL);
  const main = { tokens_in: 1_000, tokens_out: 100 };
  const helper = { tokens_in: 40_000, tokens_out: 0 };
  spend.pulse(billedPulse(0).add(main));
  spend.subagent({ id: 'a', agent: 'Explore', model: 'claude-haiku-5-5', spent: helper, tools: 3, ms: 10, done: true });
  expect(spend.total()).toEqual(addSpent(pricedOf(REFERENCE_MODEL, main), pricedOf('claude-haiku-5-5', helper)));
  expect(spend.subagents()[0]?.spent.weighted).toBe(1_000);
});

test('a runtime that reports usage per turn builds a pulse from it', () => {
  const pulse = billedPulse(5);
  pulse.add({ tokens_in: 100, tokens_out: 10, cache_read: 40 });
  expect(pulse.add({ tokens_in: 50, tokens_out: 5 })).toMatchObject({ started: 5, tokens: 15, input: 150, cacheRead: 40 });
});

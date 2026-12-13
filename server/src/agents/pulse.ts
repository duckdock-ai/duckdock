import type { SDKPartialAssistantMessage } from '@anthropic-ai/claude-agent-sdk';
import type { Pulse } from './pulse.shared.js';

type StreamEvent = SDKPartialAssistantMessage['event'];

export function pulseMeter(started = Date.now()) {
  let settled = 0;
  let current = 0;
  let input = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  let thinking: number | null = null;
  let thought = 0;
  return {
    take(ev: StreamEvent): boolean {
      if (ev.type === 'message_start') {
        const usage = ev.message.usage;
        settled += current;
        current = 0;
        cacheRead += usage.cache_read_input_tokens ?? 0;
        cacheWrite += usage.cache_creation_input_tokens ?? 0;
        input += usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
        return true;
      }
      if (ev.type === 'message_delta') { current = ev.usage.output_tokens; return true; }
      if (ev.type === 'content_block_start' && ev.content_block.type === 'thinking') { thinking = Date.now(); return true; }
      if (ev.type === 'content_block_stop' && thinking !== null) { thought = Date.now() - thinking; thinking = null; return true; }
      return false;
    },
    pulse: (): Pulse => ({ started, tokens: settled + current, input, cacheRead, cacheWrite, thinking, thought }),
  };
}

const pulses = new Map<string, Pulse>();
export const taskPulse = (id: string): Pulse | null => pulses.get(id) ?? null;
export const setTaskPulse = (id: string, pulse: Pulse | null) => { if (pulse) pulses.set(id, { ...pulse, started: pulses.get(id)?.started ?? pulse.started }); else pulses.delete(id); };

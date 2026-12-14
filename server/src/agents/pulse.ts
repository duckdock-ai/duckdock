import type { SDKPartialAssistantMessage } from '@anthropic-ai/claude-agent-sdk';
import type { Opening, Pulse } from './pulse.shared.js';
import type { Billed } from '../shapes/tokens.shared.js';

type StreamEvent = SDKPartialAssistantMessage['event'];

export function promptTally() {
  let input = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  let cacheWriteHour = 0;
  let opening: Opening | undefined;
  return {
    add(sent: number, read: number, written: number, writtenHour = 0) {
      opening ??= { read, written };
      input += sent;
      cacheRead += read;
      cacheWrite += written;
      cacheWriteHour += writtenHour;
    },
    shown: (): Pick<Pulse, 'input' | 'cacheRead' | 'cacheWrite' | 'cacheWriteHour' | 'opening'> => ({ input, cacheRead, cacheWrite, cacheWriteHour, ...(opening ? { opening } : {}) }),
  };
}

export function pulseMeter(started = Date.now(), hourByDefault = false) {
  let settled = 0;
  let current = 0;
  const prompt = promptTally();
  let thinking: number | null = null;
  let thought = 0;
  return {
    take(ev: StreamEvent): boolean {
      if (ev.type === 'message_start') {
        const usage = ev.message.usage;
        const read = usage.cache_read_input_tokens ?? 0;
        const written = usage.cache_creation_input_tokens ?? 0;
        settled += current;
        current = 0;
        const hour = usage.cache_creation ? usage.cache_creation.ephemeral_1h_input_tokens : hourByDefault ? written : 0;
        prompt.add(usage.input_tokens + read + written, read, written, hour);
        return true;
      }
      if (ev.type === 'message_delta') { current = ev.usage.output_tokens; return true; }
      if (ev.type === 'content_block_start' && ev.content_block.type === 'thinking') { thinking = Date.now(); return true; }
      if (ev.type === 'content_block_stop' && thinking !== null) { thought = Date.now() - thinking; thinking = null; return true; }
      return false;
    },
    pulse: (): Pulse => ({ started, tokens: settled + current, ...prompt.shown(), thinking, thought }),
  };
}

export function billedPulse(started = Date.now()) {
  const prompt = promptTally();
  let output = 0;
  return {
    add(spent: Billed): Pulse {
      prompt.add(spent.tokens_in, spent.cache_read ?? 0, spent.cache_write ?? 0, spent.cache_write_hour ?? 0);
      output += spent.tokens_out;
      return { started, tokens: output, ...prompt.shown(), thinking: null, thought: 0 };
    },
  };
}

export const openingLine = (agent: string, pulse: Pulse | null | undefined): string => (pulse?.opening ? `prompt prefix of ${agent}: ${pulse.opening.read} tokens reused, ${pulse.opening.written} written` : '');

const pulses = new Map<string, Pulse>();
export const taskPulse = (id: string): Pulse | null => pulses.get(id) ?? null;
export const setTaskPulse = (id: string, pulse: Pulse | null) => { if (pulse) pulses.set(id, { ...pulse, started: pulses.get(id)?.started ?? pulse.started }); else pulses.delete(id); };

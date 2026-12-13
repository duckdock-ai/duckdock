import type { Pulse } from '../../pulse.shared.js';
import type { TurnEvent } from './transcript.js';

export function turnMeter(started = Date.now()) {
  let settled = 0;
  let current = 0;
  let input = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  let thinking: number | null = null;
  let thought = 0;
  const think = (on: boolean): boolean => {
    if (on) { thinking = Date.now(); return true; }
    if (thinking === null) return false;
    thought = Date.now() - thinking;
    thinking = null;
    return true;
  };
  return {
    take(ev: TurnEvent): boolean {
      switch (ev.kind) {
        case 'output': current = ev.tokens; return true;
        case 'thinking': return think(ev.on);
        case 'answer': {
          const { usage } = ev.answer;
          settled += usage.output;
          current = 0;
          input += usage.input;
          cacheRead += usage.cacheRead;
          cacheWrite += usage.cacheWrite;
          return true;
        }
        default: { const unknown: never = ev; return unknown; }
      }
    },
    pulse: (): Pulse => ({ started, tokens: settled + current, input, cacheRead, cacheWrite, thinking, thought }),
  };
}

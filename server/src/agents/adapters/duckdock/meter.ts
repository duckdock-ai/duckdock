import type { Pulse } from '../../pulse.shared.js';
import { promptTally } from '../../pulse.js';
import type { TurnEvent } from './transcript.js';

export function turnMeter(started = Date.now()) {
  let settled = 0;
  let current = 0;
  const prompt = promptTally();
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
        case 'text': case 'retry': return false;
        case 'answer': {
          const { usage } = ev.answer;
          settled += usage.output;
          current = 0;
          prompt.add(usage.input, usage.cacheRead, usage.cacheWrite, usage.cacheWriteHour ?? 0);
          return true;
        }
        default: { const unknown: never = ev; return unknown; }
      }
    },
    pulse: (): Pulse => ({ started, tokens: settled + current, ...prompt.shown(), thinking, thought }),
  };
}

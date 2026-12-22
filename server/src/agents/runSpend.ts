import type { Pulse } from './pulse.shared.js';
import { addSpent, type Billed } from '../shapes/tokens.shared.js';
import { pricedOf, servedHere, type Priced } from './prices.js';

export interface SubagentSpend { id: string; agent: string; model: string; spent: Billed; tools: number; ms: number; done: boolean }
export interface PricedSubagent extends Omit<SubagentSpend, 'spent'> { spent: Priced }

export const pulseSpent = (pulse: Pulse | null | undefined): Billed => ({ tokens_in: pulse?.input ?? 0, tokens_out: pulse?.tokens ?? 0, cache_read: pulse?.cacheRead ?? 0, cache_write: pulse?.cacheWrite ?? 0, cache_write_hour: pulse?.cacheWriteHour ?? 0 });

export function runSpend(model: string, place: { base_url: string } | null = null) {
  let main: Pulse | null = null;
  let ranOn = model;
  let free = !!place && servedHere(place);
  const subagents = new Map<string, SubagentSpend>();
  const priced = (): PricedSubagent[] => [...subagents.values()].map((one) => ({ ...one, spent: pricedOf(one.model || ranOn, one.spent, free) }));
  return {
    model: () => ranOn,
    ranOn(resolved: string) { if (resolved) ranOn = resolved; },
    servedBy(connection: { base_url: string }) { free = servedHere(connection); },
    pulse(pulse: Pulse) { main = pulse; },
    subagent(one: SubagentSpend) { subagents.set(one.id, one); },
    subagents: priced,
    total(): Priced {
      return priced().reduce((sum, one) => addSpent(sum, one.spent), pricedOf(ranOn, pulseSpent(main), free));
    },
  };
}
export type RunSpend = ReturnType<typeof runSpend>;

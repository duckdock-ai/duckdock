export interface Billed { tokens_in: number; tokens_out: number; cache_read?: number | undefined; cache_write?: number | undefined; cache_write_hour?: number | undefined; weighted?: number | undefined }
export interface Split { fresh: number; read: number; write: number; out: number }
export type CacheTtl = '5m' | '1h';
export const LEAD_HOUR_AFTER_MS = 300_000;
export const leadCacheTtl = (lastTurn: number | null, now: number): CacheTtl => (lastTurn !== null && now - lastTurn > LEAD_HOUR_AFTER_MS ? '1h' : '5m');
export function splitOf(spent: Billed): Split {
  const read = spent.cache_read ?? 0;
  const write = spent.cache_write ?? 0;
  return { fresh: Math.max(0, spent.tokens_in - read - write), read, write, out: spent.tokens_out };
}
export const newOf = (spent: Billed): number => Math.max(0, spent.tokens_in - (spent.cache_read ?? 0));
export const plainOf = (spent: Billed): number => newOf(spent) + spent.tokens_out;
export const weightedOf = (spent: Billed): number => spent.weighted ?? 0;
export const anySpent = (spent: Billed): boolean => spent.tokens_in + spent.tokens_out > 0;
export function addSpent(a: Billed, b: Billed): Required<Billed> {
  return { tokens_in: a.tokens_in + b.tokens_in, tokens_out: a.tokens_out + b.tokens_out, cache_read: (a.cache_read ?? 0) + (b.cache_read ?? 0), cache_write: (a.cache_write ?? 0) + (b.cache_write ?? 0), cache_write_hour: (a.cache_write_hour ?? 0) + (b.cache_write_hour ?? 0), weighted: (a.weighted ?? 0) + (b.weighted ?? 0) };
}

export interface Billed { tokens_in: number; tokens_out: number; cache_read?: number | undefined; cache_write?: number | undefined; cache_write_hour?: number | undefined }
export interface Split { fresh: number; read: number; write: number; out: number }
export interface Price { input: number; write5m: number; write1h: number; read: number; output: number }

export const PRICES_USD_PER_MTOK: Readonly<Record<string, Price>> = {
  'claude-fable-5-2': { input: 8, write5m: 10, write1h: 16, read: 0.2, output: 40 },
  'claude-mythos-5-2': { input: 8, write5m: 10, write1h: 16, read: 0.2, output: 40 },
  'claude-fable-5-1': { input: 10, write5m: 12.5, write1h: 20, read: 0.25, output: 50 },
  'claude-mythos-5-1': { input: 10, write5m: 12.5, write1h: 20, read: 0.25, output: 50 },
  'claude-fable-5': { input: 10, write5m: 12.5, write1h: 20, read: 1, output: 50 },
  'claude-mythos-5': { input: 10, write5m: 12.5, write1h: 20, read: 1, output: 50 },
  'claude-opus-5-5': { input: 4, write5m: 5, write1h: 8, read: 0.2, output: 20 },
  'claude-opus-5': { input: 5, write5m: 6.25, write1h: 10, read: 0.5, output: 25 },
  'claude-opus-4-8': { input: 5, write5m: 6.25, write1h: 10, read: 0.5, output: 25 },
  'claude-opus-4-7': { input: 5, write5m: 6.25, write1h: 10, read: 0.5, output: 25 },
  'claude-opus-4-6': { input: 5, write5m: 6.25, write1h: 10, read: 0.5, output: 25 },
  'claude-opus-4-5': { input: 5, write5m: 6.25, write1h: 10, read: 0.5, output: 25 },
  'claude-opus-4': { input: 15, write5m: 18.75, write1h: 30, read: 1.5, output: 75 },
  'claude-sonnet-5-5': { input: 2, write5m: 2.5, write1h: 4, read: 0.1, output: 10 },
  'claude-sonnet-5': { input: 2, write5m: 2.5, write1h: 4, read: 0.2, output: 10 },
  'claude-sonnet-4': { input: 3, write5m: 3.75, write1h: 6, read: 0.3, output: 15 },
  'claude-haiku-5-5': { input: 0.1, write5m: 0.125, write1h: 0.2, read: 0.01, output: 0.5 },
  'claude-haiku-4-5': { input: 1, write5m: 1.25, write1h: 2, read: 0.1, output: 5 },
};
export const MODEL_ALIASES: Readonly<Record<string, string>> = { fable: 'claude-fable-5-2', mythos: 'claude-mythos-5-2', opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5' };
export const DEFAULT_PRICED_MODEL = 'claude-opus-5-5';
const CONTEXT_SUFFIX = /\[[^\]]*\]$/;

function pricedId(model: string): string | undefined {
  const id = model.trim().toLowerCase().replace(CONTEXT_SUFFIX, '');
  const named = MODEL_ALIASES[id] ?? id;
  return Object.keys(PRICES_USD_PER_MTOK).filter((key) => named.includes(key)).sort((a, b) => b.length - a.length)[0];
}
export function priceOf(model: string): Price {
  const fallback = PRICES_USD_PER_MTOK[DEFAULT_PRICED_MODEL];
  if (!fallback) throw new Error(`no price for the default model ${DEFAULT_PRICED_MODEL}`);
  const id = pricedId(model);
  return (id ? PRICES_USD_PER_MTOK[id] : undefined) ?? fallback;
}
export type CacheTtl = '5m' | '1h';
export const LEAD_HOUR_AFTER_MS = 300_000;
export const leadCacheTtl = (lastTurn: number | null, now: number): CacheTtl => (lastTurn !== null && now - lastTurn > LEAD_HOUR_AFTER_MS ? '1h' : '5m');
export const weightsOf = (price: Price) => ({ fresh: 1, write: price.write5m / price.input, writeHour: price.write1h / price.input, read: price.read / price.input, out: price.output / price.input }) as const;
export const TOKEN_WEIGHTS = weightsOf(priceOf(DEFAULT_PRICED_MODEL));
export const WEIGHTS_TEXT = `fresh input counts once, a cache write ${TOKEN_WEIGHTS.write} times (${TOKEN_WEIGHTS.writeHour} times for a write kept for an hour), a cache read ${TOKEN_WEIGHTS.read} times and output ${TOKEN_WEIGHTS.out} times, as ${DEFAULT_PRICED_MODEL} is priced`;

export function splitOf(spent: Billed): Split {
  const read = spent.cache_read ?? 0;
  const write = spent.cache_write ?? 0;
  return { fresh: Math.max(0, spent.tokens_in - read - write), read, write, out: spent.tokens_out };
}
export const newOf = (spent: Billed): number => Math.max(0, spent.tokens_in - (spent.cache_read ?? 0));
export function weightedOf(spent: Billed): number {
  const split = splitOf(spent);
  const hour = Math.min(spent.cache_write_hour ?? 0, split.write);
  return Math.round(split.fresh * TOKEN_WEIGHTS.fresh + (split.write - hour) * TOKEN_WEIGHTS.write + hour * TOKEN_WEIGHTS.writeHour + split.read * TOKEN_WEIGHTS.read + split.out * TOKEN_WEIGHTS.out);
}
export const anySpent = (spent: Billed): boolean => spent.tokens_in + spent.tokens_out > 0;
export function addSpent(a: Billed, b: Billed): Required<Billed> {
  return { tokens_in: a.tokens_in + b.tokens_in, tokens_out: a.tokens_out + b.tokens_out, cache_read: (a.cache_read ?? 0) + (b.cache_read ?? 0), cache_write: (a.cache_write ?? 0) + (b.cache_write ?? 0), cache_write_hour: (a.cache_write_hour ?? 0) + (b.cache_write_hour ?? 0) };
}

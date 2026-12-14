import { expect, test } from 'bun:test';
import { LEAD_HOUR_AFTER_MS, leadCacheTtl, DEFAULT_PRICED_MODEL, priceOf, PRICES_USD_PER_MTOK, TOKEN_WEIGHTS, weightedOf } from '../src/shapes/tokens.shared.js';

test('output counts five times fresh input and a cache read a twentieth, as Opus 5.5 is billed', () => {
  expect(weightedOf({ tokens_in: 0, tokens_out: 1_000 })).toBe(5_000);
  expect(weightedOf({ tokens_in: 1_000, tokens_out: 0, cache_read: 1_000 })).toBe(50);
  expect(weightedOf({ tokens_in: 1_000, tokens_out: 0, cache_write: 1_000 })).toBe(1_250);
  expect(weightedOf({ tokens_in: 1_000, tokens_out: 0 })).toBe(1_000);
});

test('a cache write kept for an hour weighs twice fresh input, the rest of the writes as five-minute ones', () => {
  expect(weightedOf({ tokens_in: 1_000, tokens_out: 0, cache_write: 1_000, cache_write_hour: 1_000 })).toBe(2_000);
  expect(weightedOf({ tokens_in: 1_000, tokens_out: 0, cache_write: 1_000, cache_write_hour: 400 })).toBe(1_550);
});

test('the lead keeps its cache for an hour only after the person was away longer than five minutes', () => {
  const now = Date.now();
  expect(leadCacheTtl(null, now)).toBe('5m');
  expect(leadCacheTtl(now - LEAD_HOUR_AFTER_MS + 1, now)).toBe('5m');
  expect(leadCacheTtl(now - LEAD_HOUR_AFTER_MS - 1, now)).toBe('1h');
});

test('a model is priced by its family, an alias by the newest of it, anything else by the stated default', () => {
  expect(priceOf('claude-sonnet-5-5')).toEqual({ input: 2, write5m: 2.5, write1h: 4, read: 0.1, output: 10 });
  expect(priceOf('opus')).toBe(priceOf('claude-opus-5-5'));
  expect(priceOf('claude-opus-5-5[1m]')).toBe(priceOf('claude-opus-5-5'));
  expect(priceOf('us.anthropic.claude-haiku-4-5-20251001-v1:0').output).toBe(5);
  expect(priceOf('claude-opus-4-1-20250805').input).toBe(15);
  expect(priceOf('claude-opus-4-6').input).toBe(5);
  expect(priceOf('gpt-5-codex')).toBe(priceOf(DEFAULT_PRICED_MODEL));
  expect(PRICES_USD_PER_MTOK[DEFAULT_PRICED_MODEL]).toBeDefined();
});

test('the budget weights are the price ratios of the default model', () => {
  const price = priceOf(DEFAULT_PRICED_MODEL);
  expect(TOKEN_WEIGHTS).toEqual({ fresh: 1, write: price.write5m / price.input, writeHour: price.write1h / price.input, read: price.read / price.input, out: price.output / price.input });
});

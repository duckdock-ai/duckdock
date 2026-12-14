import { expect, test } from 'bun:test';
import { LEAD_HOUR_AFTER_MS, leadCacheTtl, addSpent } from '../src/shapes/tokens.shared.js';
import { catalogPrice, priceOf, pricedOf, REFERENCE_MODEL, weighedOf, weightsOf } from '../src/agents/prices.js';
import { catalogFromModelsDev } from '../src/agents/modelCatalog.js';

test('on the reference model output counts five times fresh input and a cache read a twentieth', () => {
  expect(weighedOf(REFERENCE_MODEL, { tokens_in: 0, tokens_out: 1_000 })).toBe(5_000);
  expect(weighedOf(REFERENCE_MODEL, { tokens_in: 1_000, tokens_out: 0, cache_read: 1_000 })).toBe(50);
  expect(weighedOf(REFERENCE_MODEL, { tokens_in: 1_000, tokens_out: 0, cache_write: 1_000 })).toBe(1_250);
  expect(weighedOf(REFERENCE_MODEL, { tokens_in: 1_000, tokens_out: 0 })).toBe(1_000);
});

test('a cache write kept for an hour weighs twice fresh input, the rest of the writes as five-minute ones', () => {
  expect(weighedOf(REFERENCE_MODEL, { tokens_in: 1_000, tokens_out: 0, cache_write: 1_000, cache_write_hour: 1_000 })).toBe(2_000);
  expect(weighedOf(REFERENCE_MODEL, { tokens_in: 1_000, tokens_out: 0, cache_write: 1_000, cache_write_hour: 400 })).toBe(1_550);
});

test('every run is weighed by the price of its own model, so the same tokens on a cheaper model use less of a limit', () => {
  const spent = { tokens_in: 100_000, tokens_out: 10_000, cache_read: 80_000, cache_write: 10_000 };
  const opus = weighedOf('claude-opus-5-5', spent);
  expect(weighedOf('claude-sonnet-5-5', spent)).toBe(Math.round(opus / 2));
  expect(weighedOf('claude-haiku-5-5', { tokens_in: 40_000, tokens_out: 4_000 })).toBe(1_000 + 500);
  expect(weighedOf('haiku', spent)).toBe(weighedOf('claude-haiku-5-5', spent));
  expect(pricedOf('claude-sonnet-5-5', spent)).toMatchObject({ ...spent, weighted: weighedOf('claude-sonnet-5-5', spent) });
});

test('a model is found by its id, its alias, a context suffix or a provider prefix, and an unknown one is priced as the reference', () => {
  expect(priceOf('claude-sonnet-5-5')).toEqual({ input: 2, write5m: 2.5, write1h: 4, read: 0.1, output: 10 });
  expect(priceOf('opus')).toEqual(priceOf('claude-opus-5-5'));
  expect(priceOf('claude-opus-5-5[1m]')).toEqual(priceOf('claude-opus-5-5'));
  expect(priceOf('us.anthropic.claude-haiku-4-5-20251001-v1:0').output).toBe(5);
  expect(catalogPrice('no-such-model')).toBeNull();
  expect(priceOf('no-such-model')).toEqual(priceOf(REFERENCE_MODEL));
  expect(weightsOf(REFERENCE_MODEL).fresh).toBe(1);
});

test('a price without cache prices from models.dev charges cache traffic as input, and a free local model weighs nothing', () => {
  const catalog = catalogFromModelsDev(JSON.stringify({
    openai: { models: { 'gpt-plain': { reasoning: false, cost: { input: 1, output: 4, cache_read: 0.1 } } } },
    lmstudio: { models: { 'qwen/local': { reasoning: false, cost: { input: 0, output: 0 } } } },
  }));
  expect(catalog.openai?.['gpt-plain']?.cost).toEqual({ input: 1, output: 4, cache_read: 0.1 });
  expect(catalogPrice('gpt-plain', catalog)).toEqual({ input: 1, write5m: 1, write1h: 1, read: 0.1, output: 4 });
  expect(catalogPrice('qwen/local', catalog)).toEqual({ input: 0, write5m: 0, write1h: 0, read: 0, output: 0 });
  expect(weighedOf('lmstudio-free-model-unknown', { tokens_in: 10, tokens_out: 0 })).toBe(10);
});

test('weighted spend adds up across runs on different models', () => {
  const a = pricedOf('claude-opus-5-5', { tokens_in: 1_000, tokens_out: 0 });
  const b = pricedOf('claude-haiku-5-5', { tokens_in: 1_000, tokens_out: 0 });
  expect(addSpent(a, b).weighted).toBe(1_000 + 25);
});

test('the lead keeps its cache for an hour only after the person was away longer than five minutes', () => {
  const now = Date.now();
  expect(leadCacheTtl(null, now)).toBe('5m');
  expect(leadCacheTtl(now - LEAD_HOUR_AFTER_MS + 1, now)).toBe('5m');
  expect(leadCacheTtl(now - LEAD_HOUR_AFTER_MS - 1, now)).toBe('1h');
});

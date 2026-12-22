import { catalogLists, catalogModel, type Catalog, type CatalogCost } from './modelCatalog.js';
import { splitOf, type Billed } from '../shapes/tokens.shared.js';
import { isLoopbackAddress } from '../platform/net.js';
import { providerSpec } from './providers.shared.js';

export interface Price { input: number; write5m: number; write1h: number; read: number; output: number }
export interface Weights { fresh: number; write: number; writeHour: number; read: number; out: number }

export const REFERENCE_MODEL = 'claude-opus-5-5';
export const HOUR_WRITE_TIMES_INPUT = 2;
export const MODEL_ALIASES: Readonly<Record<string, string>> = { fable: 'claude-fable-5-2', mythos: 'claude-mythos-5-2', opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5' };
const CONTEXT_SUFFIX = /\[[^\]]*\]$/;
const LOCAL_HOST_NAME = /^(?:localhost|.+\.localhost)$/;
const IPV6_BRACKETS = /^\[|\]$/g;

const priceFrom = (cost: CatalogCost): Price => ({
  input: cost.input,
  write5m: cost.cache_write ?? cost.input,
  write1h: cost.cache_write === undefined ? cost.input : cost.input * HOUR_WRITE_TIMES_INPUT,
  read: cost.cache_read ?? cost.input,
  output: cost.output,
});

function costByFamily(name: string, catalog?: Catalog): CatalogCost | undefined {
  const priced = catalogLists(catalog).flatMap((list) => Object.entries(list).flatMap(([id, model]) => (model.cost && name.includes(id) ? [{ id, cost: model.cost }] : [])));
  return priced.sort((a, b) => b.id.length - a.id.length)[0]?.cost;
}

export function catalogPrice(model: string, catalog?: Catalog): Price | null {
  const id = model.trim().toLowerCase().replace(CONTEXT_SUFFIX, '');
  if (!id) return null;
  const named = MODEL_ALIASES[id] ?? id;
  const cost = catalogModel(null, named, catalog)?.cost ?? costByFamily(named, catalog);
  return cost ? priceFrom(cost) : null;
}

function referencePrice(): Price {
  const price = catalogPrice(REFERENCE_MODEL);
  if (!price || price.input <= 0) throw new Error(`the model catalog has no price for the reference model ${REFERENCE_MODEL}`);
  return price;
}
const REFERENCE = referencePrice();

export const priceOf = (model: string): Price => catalogPrice(model) ?? REFERENCE;

const hostOnThisMachine = (host: string): boolean => LOCAL_HOST_NAME.test(host) || isLoopbackAddress(host);
export interface Served { provider: string; base_url: string; runs_here: number }
export const servedHere = (c: Served): boolean => c.runs_here === 1 || (providerSpec(c.provider)?.onThisMachine === true && hostOnThisMachine(URL.parse(c.base_url)?.hostname.toLowerCase().replace(IPV6_BRACKETS, '') ?? ''));

const PER_MILLION = 1_000_000;
export const dollarsOf = (weighted: number): number => (weighted * REFERENCE.input) / PER_MILLION;
export const weightedOfDollars = (dollars: number): number => Math.round((dollars * PER_MILLION) / REFERENCE.input);

export function weightsOf(model: string): Weights {
  const price = priceOf(model);
  const unit = REFERENCE.input;
  return { fresh: price.input / unit, write: price.write5m / unit, writeHour: price.write1h / unit, read: price.read / unit, out: price.output / unit };
}

export function weighedOf(model: string, spent: Billed, free = false): number {
  if (free) return 0;
  const w = weightsOf(model);
  const split = splitOf(spent);
  const hour = Math.min(spent.cache_write_hour ?? 0, split.write);
  return Math.round(split.fresh * w.fresh + (split.write - hour) * w.write + hour * w.writeHour + split.read * w.read + split.out * w.out);
}

export interface Priced { tokens_in: number; tokens_out: number; cache_read: number; cache_write: number; cache_write_hour: number; weighted: number }
export const pricedOf = (model: string, spent: Billed, free = false): Priced => ({ tokens_in: spent.tokens_in, tokens_out: spent.tokens_out, cache_read: spent.cache_read ?? 0, cache_write: spent.cache_write ?? 0, cache_write_hour: spent.cache_write_hour ?? 0, weighted: weighedOf(model, spent, free) });

const REFERENCE_WEIGHTS = weightsOf(REFERENCE_MODEL);
export const WEIGHTS_TEXT = `each run is weighed by the price of its own model, in units of one fresh input token of ${REFERENCE_MODEL}: on ${REFERENCE_MODEL} fresh input counts once, a cache write ${REFERENCE_WEIGHTS.write} times (${REFERENCE_WEIGHTS.writeHour} times for a write kept for an hour), a cache read ${REFERENCE_WEIGHTS.read} times and output ${REFERENCE_WEIGHTS.out} times; a cheaper model counts less, and a model without a known price counts as ${REFERENCE_MODEL}`;

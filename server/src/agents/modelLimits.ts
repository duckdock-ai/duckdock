import { z } from 'zod';
import { cache } from '../platform/cache.js';
import { readJson } from '../platform/stored.js';
import type { ModelLimits } from './adapters/duckdock/transcript.js';
import { catalogModel, providerAt, type CatalogProvider, type Reasoning } from './modelCatalog.js';

export const DEFAULT_WINDOW_TOKENS = 128_000;
export const DEFAULT_OUTPUT_TOKENS = 16_000;
export const OUTPUT_TOKENS_CAP = 32_000;
export const OUTPUT_SHARE_OF_WINDOW = 0.25;
export const PROBE_TIMEOUT_MS = 3_000;
const PROFILE_TTL_MS = 600_000;
const MAX_PROFILES = 200;
const SERVER_ROOT_SUFFIX = /\/(?:api\/)?v1\/?$|\/api\/?$|\/$/;

export interface Measured { window: number | null; output: number | null }
export interface ModelProfile { window: number; output: number; provider: CatalogProvider | null; reasoning: Reasoning | null | undefined }
export interface ModelPlace { baseUrl: string; own?: (model: string) => Promise<Measured | null> }
interface Probed extends Measured { reasoning?: Reasoning | null; loaded: boolean }

export type WindowGrower = (baseUrl: string, model: string) => Promise<number | null>;
const growers: WindowGrower[] = [];
export const registerWindowGrower = (grower: WindowGrower): void => { growers.push(grower); };
export async function grownWindow(baseUrl: string, model: string): Promise<number | null> {
  for (const grower of growers) { const grown = await grower(baseUrl, model); if (grown) return grown; }
  return null;
}

const profiles = cache<ModelProfile>({ name: 'agents.model-profiles', ttlMs: PROFILE_TTL_MS, maxEntries: MAX_PROFILES });

const positive = z.number().int().positive();
const ollamaShow = z.object({ parameters: z.string().optional(), model_info: z.record(z.string(), z.unknown()).optional(), capabilities: z.array(z.string()).optional() });
const ollamaPs = z.object({ models: z.array(z.object({ name: z.string().optional(), model: z.string().optional(), context_length: positive.optional() })) });
const lmstudioModels = z.object({ models: z.array(z.object({ key: z.string(), max_context_length: positive.nullable().optional(), loaded_instances: z.array(z.object({ config: z.object({ context_length: positive }) })).optional() })) });

const notServed = (): null => null;
const unreadable = (): string => '';
const rootOf = (baseUrl: string) => baseUrl.replace(SERVER_ROOT_SUFFIX, '');

async function asked(url: string, body?: unknown): Promise<unknown> {
  const init = body === undefined ? {} : { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } };
  const answer = await fetch(url, { ...init, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) }).catch(notServed);
  return answer?.ok ? answer.text().catch(unreadable) : '';
}

const numCtx = (parameters: string | undefined) => {
  const line = (parameters ?? '').split('\n').find((l) => l.trim().startsWith('num_ctx'));
  const value = Number(line?.trim().split(/\s+/).at(-1));
  return Number.isInteger(value) && value > 0 ? value : null;
};
const trainedCtx = (info: Record<string, unknown> | undefined) => Object.entries(info ?? {}).flatMap(([key, value]) => (key.endsWith('.context_length') && typeof value === 'number' && value > 0 ? [value] : []))[0] ?? null;

async function ollamaProbe(root: string, model: string): Promise<Probed | null> {
  const show = readJson(await asked(`${root}/api/show`, { model }), ollamaShow);
  if (!show) return null;
  const running = readJson(await asked(`${root}/api/ps`), ollamaPs)?.models.find((m) => m.model === model || m.name === model)?.context_length ?? null;
  const set = running ?? numCtx(show.parameters);
  return { window: set ?? trainedCtx(show.model_info), output: null, loaded: set !== null, reasoning: show.capabilities?.includes('thinking') ? { toggle: true } : null };
}

async function lmstudioProbe(root: string, model: string): Promise<Probed | null> {
  const found = readJson(await asked(`${root}/api/v1/models`), lmstudioModels)?.models.find((m) => m.key === model);
  if (!found) return null;
  const loaded = (found.loaded_instances ?? []).map((i) => i.config.context_length);
  return { window: loaded.length ? Math.min(...loaded) : (found.max_context_length ?? null), output: null, loaded: loaded.length > 0 };
}

const llamaProps = z.object({ default_generation_settings: z.object({ n_ctx: positive }).partial().optional() });
const llamaModels = z.object({ data: z.array(z.object({ id: z.string(), status: z.object({ args: z.array(z.string()).optional() }).partial().optional() })) });
const CTX_FLAGS = new Set(['-c', '--ctx-size']);

async function bearerJson(url: string, key: string): Promise<string> {
  const answer = await fetch(url, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) }).catch(notServed);
  return answer?.ok ? answer.text().catch(unreadable) : '';
}

export async function llamaServerWindow(baseUrl: string, key: string, model: string): Promise<Measured | null> {
  const root = rootOf(baseUrl);
  const query = `model=${encodeURIComponent(model)}&autoload=false`;
  const loaded = readJson(await bearerJson(`${root}/props?${query}`, key), llamaProps)?.default_generation_settings?.n_ctx;
  if (loaded) return { window: loaded, output: null };
  const args = readJson(await bearerJson(`${root}/models`, key), llamaModels)?.data.find((one) => one.id === model)?.status?.args ?? [];
  const at = args.findIndex((arg) => CTX_FLAGS.has(arg));
  const window = Number(args[at + 1]);
  return at >= 0 && Number.isInteger(window) && window > 0 ? { window, output: null } : null;
}

async function localProbe(baseUrl: string, model: string): Promise<Probed | null> {
  const root = rootOf(baseUrl);
  return (await ollamaProbe(root, model)) ?? lmstudioProbe(root, model);
}

export function outputFor(window: number, output: number | null): number {
  return Math.max(1, Math.min(output ?? DEFAULT_OUTPUT_TOKENS, OUTPUT_TOKENS_CAP, Math.floor(window * OUTPUT_SHARE_OF_WINDOW)));
}

async function measured(place: ModelPlace, model: string): Promise<{ profile: ModelProfile; settled: boolean }> {
  const provider = providerAt(place.baseUrl);
  const listed = catalogModel(provider, model);
  const own = await place.own?.(model).catch(notServed);
  const probed = provider ? null : await localProbe(place.baseUrl, model);
  const window = own?.window ?? probed?.window ?? listed?.context ?? DEFAULT_WINDOW_TOKENS;
  const reasoning = probed?.reasoning !== undefined ? probed.reasoning : listed?.reasoning;
  return { profile: { window, output: outputFor(window, own?.output ?? listed?.output ?? null), provider, reasoning }, settled: probed?.loaded !== false };
}

export const forgetProfile = (place: ModelPlace, model: string): void => profiles.forget(`${place.baseUrl} ${model}`);

export async function modelProfile(place: ModelPlace, model: string): Promise<ModelProfile> {
  const key = `${place.baseUrl} ${model}`;
  const known = profiles.get(key);
  if (known) return known;
  const { profile, settled } = await measured(place, model);
  return settled ? profiles.set(key, profile) : profile;
}

export const limitsOf = ({ window, output }: ModelProfile): ModelLimits => ({ window, output });

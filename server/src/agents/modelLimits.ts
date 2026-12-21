import { z } from 'zod';
import { cache } from '../platform/cache.js';
import { readJson } from '../platform/stored.js';
import type { ModelLimits } from './adapters/duckdock/transcript.js';
import { catalogModel, providerAt, type CatalogProvider, type Reasoning } from './modelCatalog.js';
import type { ChosenProperties, ModelProperties, PropertySource } from './modelProperties.shared.js';

export const DEFAULT_WINDOW_TOKENS = 32_768;
export const DEFAULT_OUTPUT_TOKENS = 16_000;
export const OUTPUT_TOKENS_CAP = 32_000;
export const OUTPUT_SHARE_OF_WINDOW = 0.25;
export const PROBE_TIMEOUT_MS = 3_000;
const PROFILE_TTL_MS = 600_000;
const MAX_PROFILES = 200;
const SERVER_ROOT_SUFFIX = /\/(?:api\/)?v1\/?$|\/api\/?$|\/$/;

export interface Measured { window: number | null; output: number | null; tools?: boolean; images?: boolean }
interface Sources { window: PropertySource; tools: PropertySource; images: PropertySource }
export interface ModelProfile { window: number; output: number; provider: CatalogProvider | null; reasoning: Reasoning | null | undefined; tools: boolean; images: boolean; sources: Sources }
export interface ModelPlace { baseUrl: string; own?: (model: string) => Promise<Measured | null>; chosen?: Record<string, ChosenProperties> }
interface Probed extends Measured { reasoning?: Reasoning | null; loaded: boolean }

const chosenShape = z.record(z.string(), z.object({ window: z.number().int().positive().optional(), tools: z.boolean().optional(), images: z.boolean().optional() }));
export const chosenProperties = (stored: string | undefined): Record<string, ChosenProperties> => readJson(stored ?? '', chosenShape) ?? {};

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
  const capabilities = show.capabilities;
  return { window: set ?? trainedCtx(show.model_info), output: null, loaded: set !== null, reasoning: capabilities?.includes('thinking') ? { toggle: true } : null, ...(capabilities ? { tools: capabilities.includes('tools'), images: capabilities.includes('vision') } : {}) };
}

async function lmstudioProbe(root: string, model: string): Promise<Probed | null> {
  const found = readJson(await asked(`${root}/api/v1/models`), lmstudioModels)?.models.find((m) => m.key === model);
  if (!found) return null;
  const loaded = (found.loaded_instances ?? []).map((i) => i.config.context_length);
  return { window: loaded.length ? Math.min(...loaded) : (found.max_context_length ?? null), output: null, loaded: loaded.length > 0 };
}

const llamaProps = z.object({ default_generation_settings: z.object({ n_ctx: positive }).partial().optional(), modalities: z.object({ vision: z.boolean() }).partial().optional(), chat_template_caps: z.object({ supports_tools: z.boolean() }).partial().optional() });
const llamaModels = z.object({ data: z.array(z.object({ id: z.string(), status: z.object({ args: z.array(z.string()).optional() }).partial().optional() })) });
const CTX_FLAGS = new Set(['-c', '--ctx-size']);

async function bearerJson(url: string, key: string): Promise<string> {
  const answer = await fetch(url, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) }).catch(notServed);
  return answer?.ok ? answer.text().catch(unreadable) : '';
}

export async function llamaServerWindow(baseUrl: string, key: string, model: string): Promise<Measured | null> {
  const root = rootOf(baseUrl);
  const query = `model=${encodeURIComponent(model)}&autoload=false`;
  const props = readJson(await bearerJson(`${root}/props?${query}`, key), llamaProps);
  const loaded = props?.default_generation_settings?.n_ctx;
  const known = { ...(props?.modalities?.vision !== undefined ? { images: props.modalities.vision } : {}), ...(props?.chat_template_caps?.supports_tools !== undefined ? { tools: props.chat_template_caps.supports_tools } : {}) };
  if (loaded) return { window: loaded, output: null, ...known };
  const args = readJson(await bearerJson(`${root}/models`, key), llamaModels)?.data.find((one) => one.id === model)?.status?.args ?? [];
  const at = args.findIndex((arg) => CTX_FLAGS.has(arg));
  const window = Number(args[at + 1]);
  return at >= 0 && Number.isInteger(window) && window > 0 ? { window, output: null, ...known } : null;
}

async function localProbe(baseUrl: string, model: string): Promise<Probed | null> {
  const root = rootOf(baseUrl);
  return (await ollamaProbe(root, model)) ?? lmstudioProbe(root, model);
}

export function outputFor(window: number, output: number | null): number {
  return Math.max(1, Math.min(output ?? DEFAULT_OUTPUT_TOKENS, OUTPUT_TOKENS_CAP, Math.floor(window * OUTPUT_SHARE_OF_WINDOW)));
}

function sourcesOf(served: number | null, listed: number | undefined, tools: boolean | undefined, images: boolean | undefined): Sources {
  const window: PropertySource = served ? 'server' : listed ? 'catalog' : 'assumed';
  return { window, tools: tools === undefined ? 'assumed' : 'server', images: images === undefined ? 'assumed' : 'server' };
}

async function measured(place: ModelPlace, model: string): Promise<{ profile: ModelProfile; settled: boolean }> {
  const provider = providerAt(place.baseUrl);
  const listed = catalogModel(provider, model);
  const own = await place.own?.(model).catch(notServed);
  const probed = provider ? null : await localProbe(place.baseUrl, model);
  const heard = { ...probed, ...own };
  const served = heard.window ?? null;
  const window = served ?? listed?.context ?? DEFAULT_WINDOW_TOKENS;
  const reasoning = probed?.reasoning !== undefined ? probed.reasoning : listed?.reasoning;
  const sources = sourcesOf(served, listed?.context, heard.tools, heard.images);
  return { profile: { window, output: outputFor(window, own?.output ?? listed?.output ?? null), provider, reasoning, tools: heard.tools ?? true, images: heard.images ?? true, sources }, settled: probed?.loaded !== false };
}

function withChosen(profile: ModelProfile, chosen: ChosenProperties | undefined): ModelProfile {
  if (!chosen) return profile;
  const window = chosen.window ?? profile.window;
  const sources: Sources = { window: chosen.window ? 'user' : profile.sources.window, tools: chosen.tools === undefined ? profile.sources.tools : 'user', images: chosen.images === undefined ? profile.sources.images : 'user' };
  return { ...profile, window, output: Math.min(profile.output, outputFor(window, profile.output)), tools: chosen.tools ?? profile.tools, images: chosen.images ?? profile.images, sources };
}

export const forgetProfile = (place: ModelPlace, model: string): void => profiles.forget(`${place.baseUrl} ${model}`);

async function measuredProfile(place: ModelPlace, model: string): Promise<ModelProfile> {
  const key = `${place.baseUrl} ${model}`;
  const known = profiles.get(key);
  if (known) return known;
  const { profile, settled } = await measured(place, model);
  return settled ? profiles.set(key, profile) : profile;
}

export async function modelProfile(place: ModelPlace, model: string): Promise<ModelProfile> {
  return withChosen(await measuredProfile(place, model), place.chosen?.[model]);
}

export async function modelProperties(place: ModelPlace, model: string): Promise<ModelProperties> {
  const profile = await modelProfile(place, model);
  return { model, window: { value: profile.window, source: profile.sources.window }, tools: { value: profile.tools, source: profile.sources.tools }, images: { value: profile.images, source: profile.sources.images } };
}

export const limitsOf = ({ window, output }: ModelProfile): ModelLimits => ({ window, output });

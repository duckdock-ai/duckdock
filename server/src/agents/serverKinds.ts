import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import { DUCKDOCK_RUNTIME } from './providers.shared.js';

export const FIND_TIMEOUT_MS = 4_000;
const API_SUFFIX = /\/v1\/?$/;
const TRAILING = /\/+$/;
const ANTHROPIC_VERSION = '2023-06-01';
const ANTHROPIC_RUNTIME = 'claude-code';
const STATUS_UNAUTHORIZED = 401;
const STATUS_FORBIDDEN = 403;

import type { Found } from './serverKinds.shared.js';

const ollamaShape = z.object({ models: z.array(z.object({ name: z.string() })) });
const lmstudioShape = z.object({ models: z.array(z.object({ key: z.string(), type: z.string().optional() })) });
const showShape = z.object({ capabilities: z.array(z.string()).optional() });
const EMBEDDING_TYPES = new Set(['embedding', 'embeddings']);
const OLLAMA_EMBEDDING = 'embedding';
const OLLAMA_CHAT = 'completion';
const propsShape = z.object({ build_info: z.string().min(1) });
const listShape = z.object({ data: z.array(z.object({ id: z.string(), type: z.string().optional(), display_name: z.string().optional() })) });

interface Asked { status: number; text: string }
const silent = (): null => null;
const unreadable = (): string => '';

async function ask(url: string, headers: Record<string, string>, body?: unknown): Promise<Asked | null> {
  const sent = body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) };
  const answer = await fetch(url, { headers: body === undefined ? headers : { ...headers, 'content-type': 'application/json' }, ...sent, signal: AbortSignal.timeout(FIND_TIMEOUT_MS) }).catch(silent);
  return answer ? { status: answer.status, text: await answer.text().catch(unreadable) } : null;
}

const refused = (asked: Asked | null) => asked?.status === STATUS_UNAUTHORIZED || asked?.status === STATUS_FORBIDDEN;

type Probe = (url: string, headers?: Record<string, string>) => Promise<Asked | null>;
interface Place { root: string; v1: string; added: boolean; secret: string }

const sorted = (all: { id: string; embedding: boolean }[]) => ({ models: all.filter((one) => !one.embedding).map((one) => one.id), embedding: all.filter((one) => one.embedding).map((one) => one.id) });

async function ollamaEmbeds(place: Place, model: string): Promise<boolean> {
  const shown = readJson((await ask(`${place.root}/api/show`, place.secret ? { authorization: `Bearer ${place.secret}` } : {}, { model }))?.text ?? '', showShape);
  const can = shown?.capabilities ?? [];
  return can.includes(OLLAMA_EMBEDDING) && !can.includes(OLLAMA_CHAT);
}

async function nativeKind(place: Place, probe: Probe): Promise<Found | null> {
  const ollama = readJson((await probe(`${place.root}/api/tags`))?.text ?? '', ollamaShape);
  if (ollama?.models.length) {
    const all = await Promise.all(ollama.models.map(async (one) => ({ id: one.name, embedding: await ollamaEmbeds(place, one.name) })));
    return { found: true, kind: 'ollama', base_url: place.v1, runtime: DUCKDOCK_RUNTIME, ...sorted(all), added_v1: place.added };
  }
  const lmstudio = readJson((await probe(`${place.root}/api/v1/models`))?.text ?? '', lmstudioShape);
  if (lmstudio?.models.length) return { found: true, kind: 'lmstudio', base_url: place.v1, runtime: DUCKDOCK_RUNTIME, ...sorted(lmstudio.models.map((one) => ({ id: one.key, embedding: EMBEDDING_TYPES.has(one.type ?? '') }))), added_v1: place.added };
  return null;
}

async function apiKind(place: Place, probe: Probe): Promise<Found | null> {
  const llama = readJson((await probe(`${place.root}/props`))?.text ?? '', propsShape);
  const openai = readJson((await probe(`${place.v1}/models`))?.text ?? '', listShape);
  if (openai?.data.length) return { found: true, kind: llama ? 'llamacpp' : 'openai', base_url: place.v1, runtime: DUCKDOCK_RUNTIME, ...sorted(openai.data.map((one) => ({ id: one.id, embedding: EMBEDDING_TYPES.has(one.type ?? '') }))), added_v1: place.added };
  const headers = { ...(place.secret ? { 'x-api-key': place.secret } : {}), 'anthropic-version': ANTHROPIC_VERSION };
  const anthropic = readJson((await probe(`${place.v1}/models`, headers))?.text ?? '', listShape);
  if (anthropic?.data.length) return { found: true, kind: 'anthropic', base_url: place.root, runtime: ANTHROPIC_RUNTIME, models: anthropic.data.map((one) => one.id), embedding: [], added_v1: false };
  return null;
}

export async function findServer(address: string, secret: string): Promise<Found> {
  const given = address.trim().replace(TRAILING, '');
  const root = given.replace(API_SUFFIX, '');
  const bearer: Record<string, string> = secret ? { authorization: `Bearer ${secret}` } : {};
  const asked: (Asked | null)[] = [];
  const probe: Probe = async (url, headers = bearer) => { const one = await ask(url, headers); asked.push(one); return one; };
  const place: Place = { root, v1: `${root}/v1`, added: !API_SUFFIX.test(given), secret };
  const found = (await nativeKind(place, probe)) ?? (await apiKind(place, probe));
  if (found) return found;
  if (asked.some(refused)) return { found: false, reason: 'key' };
  return { found: false, reason: asked.some((one) => one !== null) ? 'no_models' : 'nothing' };
}

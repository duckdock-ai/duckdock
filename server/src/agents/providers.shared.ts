import type { Way } from '../shapes/ways.shared.js';
export const SIGN_INS = ['claude', 'codex'] as const;
export type SignIn = (typeof SIGN_INS)[number];

export interface ProviderSpec {
  id: string;
  name: string;
  runtime: 'claude-code' | 'codex' | 'duckdock';
  ways: Way[];
  popular: boolean;
  icon?: string;
  signIn?: SignIn;
  baseUrl?: string;
  onThisMachine?: boolean;
  site?: string;
  adminKeys?: string;
}

export const CUSTOM_PROVIDER = 'custom';
export const DUCKDOCK_RUNTIME = 'duckdock';

export const MODEL_PROVIDERS: ProviderSpec[] = [
  { id: 'claude', icon: 'claude', name: 'Claude', runtime: 'claude-code', ways: ['local', 'token', 'api_key'], popular: true, signIn: 'claude', site: 'https://claude.ai' },
  { id: 'chatgpt', icon: 'openai', name: 'ChatGPT · OpenAI', runtime: 'codex', ways: ['local', 'api_key'], popular: true, signIn: 'codex', site: 'https://chatgpt.com', adminKeys: 'https://platform.openai.com/settings/organization/admin-keys' },
  { id: 'openrouter', icon: 'openrouter', name: 'OpenRouter', runtime: 'claude-code', ways: ['endpoint'], popular: true, baseUrl: 'https://openrouter.ai/api', site: 'https://openrouter.ai/keys' },
  { id: 'ollama', icon: 'ollama', name: 'Ollama', runtime: 'claude-code', ways: ['endpoint'], popular: true, baseUrl: 'http://localhost:11434', onThisMachine: true, site: 'https://ollama.com' },
  { id: 'lmstudio', icon: 'lmstudio', name: 'LM Studio', runtime: 'claude-code', ways: ['endpoint'], popular: false, baseUrl: 'http://localhost:1234', onThisMachine: true, site: 'https://lmstudio.ai' },
  { id: 'deepseek', icon: 'deepseek', name: 'DeepSeek', runtime: 'claude-code', ways: ['endpoint'], popular: false, baseUrl: 'https://api.deepseek.com/anthropic', site: 'https://platform.deepseek.com' },
  { id: 'zai', name: 'Z.ai · GLM', runtime: 'claude-code', ways: ['endpoint'], popular: false, baseUrl: 'https://api.z.ai/api/anthropic', site: 'https://z.ai' },
  { id: 'moonshot', name: 'Moonshot · Kimi', runtime: 'claude-code', ways: ['endpoint'], popular: false, baseUrl: 'https://api.moonshot.ai/anthropic', site: 'https://platform.moonshot.ai' },
  { id: 'openai-compatible', icon: 'openai', name: 'OpenAI API · compatible', runtime: 'duckdock', ways: ['endpoint'], popular: true },
  { id: 'ollama-openai', icon: 'ollama', name: 'Ollama · OpenAI API', runtime: 'duckdock', ways: ['endpoint'], popular: false, baseUrl: 'http://localhost:11434/v1', onThisMachine: true, site: 'https://ollama.com' },
  { id: 'lmstudio-openai', icon: 'lmstudio', name: 'LM Studio · OpenAI API', runtime: 'duckdock', ways: ['endpoint'], popular: false, baseUrl: 'http://localhost:1234/v1', onThisMachine: true, site: 'https://lmstudio.ai' },
  { id: 'vllm', name: 'vLLM', runtime: 'duckdock', ways: ['endpoint'], popular: false, baseUrl: 'http://localhost:8000/v1', onThisMachine: true, site: 'https://docs.vllm.ai' },
  { id: 'groq', name: 'Groq', runtime: 'duckdock', ways: ['endpoint'], popular: false, baseUrl: 'https://api.groq.com/openai/v1', site: 'https://console.groq.com/keys' },
  { id: 'mistral', name: 'Mistral', runtime: 'duckdock', ways: ['endpoint'], popular: false, baseUrl: 'https://api.mistral.ai/v1', site: 'https://console.mistral.ai/api-keys' },
  { id: 'gemini', name: 'Gemini · Google', runtime: 'duckdock', ways: ['endpoint'], popular: false, baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', site: 'https://aistudio.google.com/apikey' },
  { id: 'azure-openai', name: 'Azure OpenAI', runtime: 'duckdock', ways: ['endpoint'], popular: false, site: 'https://portal.azure.com' },
  { id: CUSTOM_PROVIDER, name: '', runtime: 'claude-code', ways: ['endpoint'], popular: true },
];

export const providerSpec = (id: string): ProviderSpec | undefined => MODEL_PROVIDERS.find((p) => p.id === id);
export const readsOrganizationCosts = (c: { provider: string; auth: Way }): boolean => c.auth === 'api_key' && !!providerSpec(c.provider)?.adminKeys;
export const signInProvider = (runtime: string, way: string): string => MODEL_PROVIDERS.find((p) => p.runtime === runtime && p.signIn && p.ways.some((one) => one === way))?.id ?? '';
export const modelIds = (text: string): string[] => text.split(/[\s,]+/).map((id) => id.trim()).filter(Boolean);

export const WHOLE_WINDOWS = ['five_hour', 'seven_day'] as const;
export const MODEL_WINDOWS = ['seven_day_opus', 'seven_day_sonnet'] as const;
export const NAMED_MODEL_WINDOW = 'seven_day_model';
export const USAGE_WINDOWS = [...WHOLE_WINDOWS, ...MODEL_WINDOWS, NAMED_MODEL_WINDOW] as const;
export interface UsageWindow { label: (typeof USAGE_WINDOWS)[number]; model?: string; used: number; resets: number | null }
export interface PlanUsage { windows: UsageWindow[]; failed: boolean }
const WHOLE = 100;
const LOW_LEFT = 25;
const NONE_LEFT = 10;
export const leftOf = (w: UsageWindow): number => Math.round(WHOLE - Math.max(0, Math.min(WHOLE, w.used)));
export const toneOfLeft = (percent: number): 'warning' | 'error' | undefined => (percent <= NONE_LEFT ? 'error' : percent <= LOW_LEFT ? 'warning' : undefined);
export const leftShare = (left: number, limit: number): number => (limit > 0 ? Math.round((Math.max(0, Math.min(limit, left)) / limit) * WHOLE) : 0);

export const FAILURES = ['missing', 'sign_in', 'rejected', 'billing', 'rate_limit', 'unreachable', 'timeout', 'model', 'budget', 'unknown'] as const;
export type Failure = (typeof FAILURES)[number];
export const isFailure = (reason: string): reason is Failure => FAILURES.some((one) => one === reason);
const SIGNS: [Failure, RegExp][] = [
  ['sign_in', /not logged in|please run \/login|auth login|oauth token (has )?(expired|revoked)|sign.?in (expired|required)/i],
  ['rejected', /\b401\b|\b403\b|invalid (x-)?api.?key|authentication|unauthori[sz]ed|permission/i],
  ['billing', /\b402\b|billing|credit balance|payment|insufficient (funds|balance|quota)/i],
  ['rate_limit', /\b429\b|rate.?limit|usage limit|too many requests/i],
  ['unreachable', /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|fetch failed|connection error|socket hang up|certificate/i],
  ['timeout', /timed? ?out|aborted|ETIMEDOUT/i],
  ['model', /\b404\b|model.{0,40}(not found|does not exist|not exist|unknown)|not_found_error/i],
];
export interface ModelFailure { reason: Failure; detail: string }
export function modelFailure(text: string): ModelFailure | undefined {
  const raw: unknown = JSON.parse(text);
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { reason, detail } = raw as Record<string, unknown>;
  const known = FAILURES.find((f) => f === reason);
  return known && typeof detail === 'string' ? { reason: known, detail } : undefined;
}
export const failureOf = (message: string): Failure => SIGNS.find(([, sign]) => sign.test(message))?.[0] ?? 'unknown';

import type { EffortLevel } from '@anthropic-ai/claude-agent-sdk';
import { hostEnv } from './adapters/hostEnv.js';
import { withIdleSession } from './adapters/idleSession.js';
import { connectionEnv, connectionFor } from './connections.js';
import { directApiOf, type DirectApi } from './directApi.js';
import type { Connection } from '../db.js';
import { modelIds } from './providers.shared.js';
import { cache } from '../platform/cache.js';

export const MODEL_TIERS = ['main', 'more'] as const;
export interface ModelOption { id: string; name: string; description: string; tier: (typeof MODEL_TIERS)[number]; standard?: boolean; resolves?: string; efforts?: EffortLevel[] }
const CLAUDE_STANDARD = 'default';
const claudeTier = (model: { value: string; resolvedModel?: string }): ModelOption['tier'] => (model.resolvedModel && model.resolvedModel !== model.value ? 'main' : 'more');

const MODELS_FRESH_MS = 600_000;
const MODELS_TIMEOUT_MS = 30_000;
const MAX_LISTS = 50;
const listed = cache<ModelOption[]>({ name: 'agents.models', ttlMs: MODELS_FRESH_MS, maxEntries: MAX_LISTS, dropOn: (drop) => ({ state: (event) => { if (event.area === 'connections') drop(); }, auth: () => drop() }) });

async function claudeModels(connection: Connection | undefined): Promise<ModelOption[]> {
  const env = { ...hostEnv(), ...connectionEnv(connection) };
  return withIdleSession({ env }, MODELS_TIMEOUT_MS, async (session) => (await session.supportedModels()).map((model) => ({ id: model.value, name: model.displayName, description: model.description, tier: claudeTier(model), ...(model.value === CLAUDE_STANDARD ? { standard: true } : {}), ...(model.resolvedModel ? { resolves: model.resolvedModel } : {}), ...(model.supportedEffortLevels ? { efforts: model.supportedEffortLevels } : {}) })));
}

const asOption = (description: string) => (model: { id: string; name: string }): ModelOption => ({ id: model.id, name: model.name, description, tier: 'main' });
async function listedOrTyped(api: DirectApi, connection: Connection): Promise<ModelOption[]> {
  const listed = await api.listed(connection).catch(() => []);
  if (listed.length) return listed.map(asOption(connection.name));
  return modelIds(connection.models).map((id) => asOption(connection.name)({ id, name: id }));
}

export async function listModels(runtime: string, connectionId: string | null): Promise<ModelOption[]> {
  const connection = connectionFor({ runtime, connection_id: connectionId });
  const ran = runtime || connection?.runtime || '';
  const key = `${ran}:${connection?.id ?? ''}`;
  return listed.load(key, async () => {
    const api = directApiOf(connection);
    return api && connection ? listedOrTyped(api, connection) : ran === 'claude-code' ? claudeModels(connection) : [];
  });
}

export const modelNamed = (offered: ModelOption[], id: string): string =>
  (offered.find((one) => one.id === id) ?? offered.find((one) => !one.standard && one.resolves === id) ?? offered.find((one) => one.resolves === id))?.name ?? id;

export async function standardModel(connectionId: string | null): Promise<string> {
  const offered = await listModels('claude-code', connectionId).catch(() => []);
  return offered.find((one) => one.standard)?.resolves ?? '';
}

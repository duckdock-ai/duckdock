import { runtimes } from '../agents/adapters/index.js';
import type { AgentRuntime, RuntimeCommand, RunSpec } from '../agents/adapters/types.js';
import { type Connection, type Project } from '../db.js';
import { DUCKDOCK_RUNTIME } from '../agents/directApi.js';
import { placeAgent } from '../agents/connections.js';
import { leadRuntime, roleRun } from '../settings/config.js';
import { listModels } from '../agents/models.js';
import { m } from '../platform/i18n.js';
import { cache } from '../platform/cache.js';

export interface LeadPlace { runtime: AgentRuntime; connection: Connection; model: string }
const LEAD_RUNTIME_ORDER = (c: Connection): string[] => [DUCKDOCK_RUNTIME, c.runtime];

export async function placeLead(): Promise<LeadPlace> {
  const wanted = roleRun('lead');
  const placed = await placeAgent({ runtime: leadRuntime(), connection_id: wanted.connectionId ?? '', model: wanted.model }, LEAD_RUNTIME_ORDER);
  const runtime = runtimes[placed.runtime];
  if (!runtime) throw new Error(m().unknownRuntime(placed.runtime));
  return { runtime, connection: placed.connection, model: placed.model };
}

export async function leadModels() {
  const place = await placeLead().catch(() => null);
  return place ? listModels(place.runtime.id, place.connection.id) : [];
}

const COMMANDS_FRESH_MS = 600_000;
const SLASH = /^\/([\w:.-]+)(?:\s|$)/;
const MAX_PROJECTS = 100;
const knownCommands = cache<RuntimeCommand[]>({ name: 'chat.lead-commands', ttlMs: COMMANDS_FRESH_MS, maxEntries: MAX_PROJECTS });

export async function leadCommands(project: Project, spec: (place: LeadPlace) => RunSpec): Promise<RuntimeCommand[]> {
  const place = await placeLead().catch(() => null);
  if (!place?.runtime.commands) return [];
  const { runtime } = place;
  return knownCommands.load(project.id, () => runtime.commands?.(spec(place)) ?? Promise.resolve([]));
}
export const isLeadCommand = (projectId: string, message: string) => { const name = SLASH.exec(message)?.[1]; return !!name && !!knownCommands.last(projectId)?.some((one) => one.name === name); };

import { withIdleSession } from '../agents/adapters/idleSession.js';
import { hostEnv } from '../agents/adapters/hostEnv.js';
import { claudeSettingSources, trustsRepoSettings } from '../agents/adapters/projectRules.js';
import { type Project } from '../db.js';
import { connectionEnv, connectionFor } from '../agents/connections.js';
import { roleRun } from '../settings/config.js';
import { LEAD_RUNTIME } from '../agents/providers.shared.js';
import { listModels } from '../agents/models.js';
import { cache } from '../platform/cache.js';

export const leadConnection = () => connectionFor({ runtime: LEAD_RUNTIME, connection_id: roleRun('lead').connectionId });
export const leadModels = () => listModels(LEAD_RUNTIME, leadConnection()?.id ?? null);
export interface LeadCommand { name: string; description: string; hint: string }
const COMMANDS_FRESH_MS = 600_000;
const COMMANDS_WITHIN_MS = 30_000;
const SLASH = /^\/([\w:.-]+)(?:\s|$)/;
const MAX_PROJECTS = 100;
const knownCommands = cache<LeadCommand[]>({ name: 'chat.lead-commands', ttlMs: COMMANDS_FRESH_MS, maxEntries: MAX_PROJECTS });

export async function leadCommands(project: Project): Promise<LeadCommand[]> {
  return knownCommands.load(project.id, async () => {
    const env = { ...hostEnv(), ...connectionEnv(leadConnection()) };
    const found = await withIdleSession({ cwd: project.repo_path, settingSources: claudeSettingSources(trustsRepoSettings(project)), env }, COMMANDS_WITHIN_MS, (session) => session.supportedCommands());
    return found.map((one) => ({ name: one.name, description: one.description, hint: one.argumentHint }));
  });
}
export const isLeadCommand = (projectId: string, message: string) => { const name = SLASH.exec(message)?.[1]; return !!name && !!knownCommands.last(projectId)?.some((one) => one.name === name); };

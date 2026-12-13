import { z } from 'zod';
import type { RunRole } from '../knowledge/memory.js';
import { SECOND_MS } from '../platform/units.js';

export const TOOL_AUDIENCES = ['task', 'lead', 'both'] as const;
export type ToolAudience = (typeof TOOL_AUDIENCES)[number];
export const TOOL_NAME = /^[a-z][a-z0-9_]{1,39}$/;
const TOOL_CALL_MS = 120_000;

export interface PluginToolEntry { mcpName: string; command: string; input: z.ZodObject; audience: ToolAudience; roles?: RunRole[] }
const entries = new Map<string, PluginToolEntry>();

export const mcpNameOf = (pluginId: string, name: string) => `${pluginId.replaceAll('-', '_')}_${name}`;
export function addPluginTool(entry: PluginToolEntry): () => void {
  if (entries.has(entry.mcpName)) throw new Error(`the tool "${entry.mcpName}" is already registered`);
  entries.set(entry.mcpName, entry);
  return () => { entries.delete(entry.mcpName); };
}
export const pluginToolsFor = (audience: Exclude<ToolAudience, 'both'>): PluginToolEntry[] => [...entries.values()].filter((e) => e.audience === 'both' || e.audience === audience);

export class ToolTooSlow extends Error {}
export function withinTime<T>(work: Promise<T>, name: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new ToolTooSlow(`the tool "${name}" did not answer within ${TOOL_CALL_MS / SECOND_MS} s`)), TOOL_CALL_MS); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export const fitsRun = (entry: Pick<PluginToolEntry, 'roles'>, effect: string, run: { role: RunRole; readOnly: boolean }) => (!entry.roles || entry.roles.includes(run.role)) && (!run.readOnly || effect === 'read');

export const toolAnswer = (output: unknown): string => (typeof output === 'string' ? output : JSON.stringify(output ?? null));

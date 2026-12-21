import type { RunSpec } from '../agents/adapters/types.js';
import type { ToolContext } from '../knowledge/memory.js';
import type { McpTool } from './bridge.js';
import type { Task } from '../db.js';
import { m } from '../platform/i18n.js';
import { NO_PLUGIN_PARTS, type PluginParts } from '../agents/adapters/pluginParts.js';

export interface ToolCall { tool: string; input: Record<string, unknown>; agent: string; who: 'task' | 'lead'; project_id: string; task_id: string | null }
export type ToolVerdict = { allow: true } | { allow: false; reason: string };
export interface FlowDraft { name: string; steps: { name: string; kind: string; settings: Record<string, string> }[]; edges: { from: string; to: string; on: string }[] }
export interface TaskChange { before: Task | null; patch: Partial<Task>; fields: Record<string, unknown>; actor: string }
export type TaskChangeVerdict = { refuse: string } | { fields: Record<string, unknown> } | undefined;
export type RunParts = Pick<RunSpec, 'plugins' | 'pluginConfigs' | 'pluginParts'>;

const toolGuards: ((call: ToolCall) => Promise<ToolVerdict>)[] = [];
const flowChecks: ((draft: FlowDraft) => string[])[] = [];
const runToolSources: ((ctx: ToolContext) => McpTool<ToolContext>[])[] = [];
const runPartSources: ((projectId: string) => RunParts)[] = [];
const pluginAgentSources: ((projectId: string) => string[])[] = [];
const taskChangeChecks: ((change: TaskChange) => { refused: string } | { fields: Record<string, unknown> })[] = [];

export const addToolGuard = (guard: (call: ToolCall) => Promise<ToolVerdict>) => { toolGuards.push(guard); };
export const addFlowCheck = (check: (draft: FlowDraft) => string[]) => { flowChecks.push(check); };
export const addRunToolSource = (source: (ctx: ToolContext) => McpTool<ToolContext>[]) => { runToolSources.push(source); };
export const addRunPartSource = (source: (projectId: string) => RunParts) => { runPartSources.push(source); };
export const addPluginAgentSource = (source: (projectId: string) => string[]) => { pluginAgentSources.push(source); };
export const extensionPluginAgents = (projectId: string): string[] => [...new Set(pluginAgentSources.flatMap((source) => source(projectId)))];
export const addTaskChangeCheck = (check: (change: TaskChange) => { refused: string } | { fields: Record<string, unknown> }) => { taskChangeChecks.push(check); };
export function taskChangeAllowed(change: TaskChange): { refused: string } | { fields: Record<string, unknown> } {
  let fields: Record<string, unknown> = {};
  for (const check of taskChangeChecks) {
    const verdict = check({ ...change, fields: { ...change.fields, ...fields } });
    if ('refused' in verdict) return verdict;
    fields = { ...fields, ...verdict.fields };
  }
  return { fields };
}

export async function toolAllowed(call: ToolCall): Promise<ToolVerdict> {
  for (const guard of toolGuards) {
    const verdict = await checked(guard, call);
    if (!verdict.allow) return verdict;
  }
  return { allow: true };
}
async function checked(guard: (call: ToolCall) => Promise<ToolVerdict>, call: ToolCall): Promise<ToolVerdict> {
  try { return await guard(call); }
  catch (error) { return { allow: false, reason: m().guardFailed(error instanceof Error ? error.message : String(error)) }; }
}
export const extensionFlowProblems = (draft: FlowDraft): string[] => flowChecks.flatMap((check) => check(draft));
export const extensionRunTools = (ctx: ToolContext): McpTool<ToolContext>[] => runToolSources.flatMap((source) => source(ctx));
const joinedParts = (a: PluginParts = NO_PLUGIN_PARTS, b: PluginParts = NO_PLUGIN_PARTS): PluginParts => ({
  skills: [...a.skills, ...b.skills], commands: [...a.commands, ...b.commands], agents: [...a.agents, ...b.agents], hooks: [...a.hooks, ...b.hooks], mcp: { ...a.mcp, ...b.mcp },
});
export const extensionRunParts = (projectId: string): RunParts => runPartSources.reduce<RunParts>((all, source) => {
  const parts = source(projectId);
  return {
    plugins: [...(all.plugins ?? []), ...(parts.plugins ?? [])],
    pluginConfigs: { ...all.pluginConfigs, ...parts.pluginConfigs },
    pluginParts: joinedParts(all.pluginParts, parts.pluginParts),
  };
}, {});

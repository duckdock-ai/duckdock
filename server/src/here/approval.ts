import { DUCKDOCK_TOOL } from '../platform/toolServer.js';
import { fileWriters } from '../flows/policy.js';
import { commandLines } from '../flows/shellWords.js';
import type { HereMode } from '../db.js';
import type { HereAnswer, HereAskKind } from './here.shared.js';

export type ToolClass = 'read' | 'edit' | 'command';
export type Approval = 'allow' | 'ask';
export interface Grants { mode: HereMode; programs: string[] }

export const HERE_MODE_ORDER: HereMode[] = ['ask', 'edits', 'all'];
const READS = new Set([
  'Read', 'Glob', 'Grep', 'LS', 'NotebookRead', 'WebFetch', 'WebSearch', 'TodoWrite', 'TodoRead', 'ToolSearch', 'Agent', 'Task',
  'BashOutput', 'KillShell', 'KillBash', 'ExitPlanMode', 'ListMcpResourcesTool', 'ReadMcpResourceTool', 'Skill',
]);
const COMMANDS = new Set(['Bash', 'BashSession']);
const MCP = 'mcp__';
const EDITS = new Set(fileWriters());

export function classOf(tool: string): ToolClass {
  if (EDITS.has(tool)) return 'edit';
  if (COMMANDS.has(tool)) return 'command';
  if (READS.has(tool) || tool.startsWith(DUCKDOCK_TOOL)) return 'read';
  return tool.startsWith(MCP) ? 'command' : 'read';
}

export function programsOf(command: string): string[] {
  return [...new Set(commandLines(command).map((argv) => argv.find((word) => !/^\w+=/.test(word)) ?? '').filter(Boolean).map((word) => word.split('/').at(-1) ?? word))];
}

const commandOf = (input: Record<string, unknown>): string => (typeof input.command === 'string' ? input.command : '');

export function approvalOf(grants: Grants, tool: string, input: Record<string, unknown>): Approval {
  const kind = classOf(tool);
  if (kind === 'read' || grants.mode === 'all') return 'allow';
  if (kind === 'edit') return grants.mode === 'edits' ? 'allow' : 'ask';
  if (tool !== 'Bash') return 'ask';
  const programs = programsOf(commandOf(input));
  return programs.length > 0 && programs.every((p) => grants.programs.includes(p)) ? 'allow' : 'ask';
}

export const askKindOf = (tool: string): HereAskKind => (classOf(tool) === 'edit' ? 'edit' : 'command');

export function grantedAfter(grants: Grants, kind: HereAskKind, answer: HereAnswer, input: Record<string, unknown>): Grants {
  if (answer !== 'always') return grants;
  if (kind === 'edit') return { ...grants, mode: grants.mode === 'ask' ? 'edits' : grants.mode };
  if (kind === 'command') return { ...grants, programs: [...new Set([...grants.programs, ...programsOf(commandOf(input))])] };
  return grants;
}

export const nextMode = (mode: HereMode): HereMode => HERE_MODE_ORDER[(HERE_MODE_ORDER.indexOf(mode) + 1) % HERE_MODE_ORDER.length] ?? 'ask';

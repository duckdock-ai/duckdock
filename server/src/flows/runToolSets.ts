import type { RunRole, ToolContext } from '../knowledge/memory.js';

const WORKING_SET: Record<RunRole, readonly string[]> = {
  work: ['report_result', 'ask_operator', 'block_task', 'leave_note', 'propose_task', 'memory_search', 'memory_read'],
  review: ['submit_review', 'ask_operator', 'memory_search', 'memory_read'],
};
const LOADED_WHEN: Record<string, (ctx: ToolContext) => boolean> = {
  ask_doubter: (ctx) => ctx.contract?.doubt === true,
  attach_file: (ctx) => !!ctx.output,
  skill_read: (ctx) => !!ctx.skills?.length,
};
const LINKED_ONLY = ['linked_files', 'linked_read', 'linked_search', 'linked_knowledge'];

export interface RunToolShape { name: string; roles?: RunRole[] }

const named = (tool: RunToolShape, ctx: ToolContext) => ctx.stepTools?.includes(tool.name) === true;

export function runMayHave(tool: RunToolShape, ctx: ToolContext): boolean {
  if (LINKED_ONLY.includes(tool.name) && !ctx.linked?.length) return false;
  return !tool.roles || tool.roles.includes(ctx.role) || named(tool, ctx);
}

export const loadedAtStart = (tool: RunToolShape, ctx: ToolContext): boolean => WORKING_SET[ctx.role].includes(tool.name) || named(tool, ctx) || LOADED_WHEN[tool.name]?.(ctx) === true;

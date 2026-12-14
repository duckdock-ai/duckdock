import type { RunRole, ToolContext } from '../knowledge/memory.js';

const WORKING_SET: readonly string[] = ['report_result', 'submit_review', 'ask_operator', 'report_problem', 'block_task', 'leave_note', 'propose_task', 'memory_search', 'memory_read'];
export const STEP_RESULT: Record<RunRole, string> = { work: 'report_result', review: 'submit_review' };
const LOADED_WHEN: Record<string, (ctx: ToolContext) => boolean> = {
  ask_doubter: (ctx) => ctx.contract?.doubt === true,
  attach_file: (ctx) => !!ctx.output,
  skill_read: (ctx) => !!ctx.skills?.length,
};
const LINKED_ONLY = ['linked_files', 'linked_read', 'linked_search', 'linked_knowledge'];

export interface RunToolShape { name: string; roles?: RunRole[] }

const named = (tool: RunToolShape, ctx: ToolContext) => ctx.stepTools?.includes(tool.name) === true;

export const ofOtherRole = (tool: RunToolShape, ctx: ToolContext): boolean => !!tool.roles && !tool.roles.includes(ctx.role) && !named(tool, ctx);

export function runMayHave(tool: RunToolShape, ctx: ToolContext): boolean {
  if (ctx.only && !ctx.only.includes(tool.name)) return false;
  if (LINKED_ONLY.includes(tool.name) && !ctx.linked?.length) return false;
  return !ofOtherRole(tool, ctx) || WORKING_SET.includes(tool.name);
}

export const loadedAtStart = (tool: RunToolShape, ctx: ToolContext): boolean => WORKING_SET.includes(tool.name) || named(tool, ctx) || LOADED_WHEN[tool.name]?.(ctx) === true;

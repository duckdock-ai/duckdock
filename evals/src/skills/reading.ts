import type { GradeContext, Tally, ToolCall } from '../lib/grade.js';
import type { DraftCall } from '../record.js';

export const LEAD_SKILL = 'duckdock';
export const WORKER_SKILL = 'duckdock-worker';
export const SHARE = { read: 0.5, followed: 0.5 };

export interface Needed { skill: string; file: string }

const LEAD_COMMAND = 'command ';
const toolOf = (name: string) => name.split('__').at(-1) ?? name;
const said = (value: unknown) => (typeof value === 'string' ? value : '');
const pathOf = (needed: Needed) => `references/${needed.file}`;

function readsIt(call: ToolCall, needed: Needed): boolean {
  const tool = toolOf(call.tool);
  if (tool === 'skill_read') return said(call.input.name) === needed.skill && said(call.input.file).endsWith(pathOf(needed));
  if (tool === 'Read') return said(call.input.file_path).endsWith(`${needed.skill}/${pathOf(needed)}`);
  return false;
}

export const readReference = (calls: ToolCall[] | null, needed: Needed): boolean => (calls ?? []).some((call) => readsIt(call, needed));

export function scoreRead(score: Tally, context: GradeContext, needed: Needed) {
  const loaded = (context.calls ?? []).filter((call) => toolOf(call.tool) === 'skill_read').map((call) => said(call.input.file) || said(call.input.name));
  score.check(SHARE.read, readReference(context.calls, needed), `read ${needed.skill}/${pathOf(needed)} (loaded: ${loaded.join(', ') || 'nothing'})`);
}

export const callsOf = (context: GradeContext, who: ToolCall['who'], tool: string): ToolCall[] => (context.calls ?? []).filter((call) => call.who === who && toolOf(call.tool) === tool);

export const leadRan = (context: GradeContext, name: string): string[] => context.made.calls.filter((line) => line.startsWith(LEAD_COMMAND) && line.includes(`"name":"${name}"`));

export const drafted = (context: GradeContext, names: string[]): DraftCall[] => context.drafts.filter((one) => names.includes(one.command));

export const commandsSeen = (context: GradeContext) => [...context.drafts.map((one) => one.command), ...context.made.calls.filter((line) => line.startsWith(LEAD_COMMAND)).map((line) => /"name":"([^"]+)"/.exec(line)?.[1] ?? '')].filter(Boolean).join(', ') || 'none';

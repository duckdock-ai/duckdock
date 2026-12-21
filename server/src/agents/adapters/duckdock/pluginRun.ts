import { SUBAGENT_TOOL } from '../claudeSubagents.js';
import { NO_PLUGIN_PARTS, namespaced, writtenSkills, type PluginParts, type SkillPlace, type SkillRef } from '../pluginParts.js';
import type { RunSpec } from '../types.js';
import { agentTool, GENERAL_AGENT, type Started } from './agentTool.js';
import { runLoop, type LoopHooks, type LoopTool } from './loop.js';
import { pluginHookRunner, type HookRunner } from './pluginHooks.js';
import { memoryStore } from './sessionStore.js';
import type { ShellPlace } from './shellTool.js';
import { NO_USAGE, type ModelPort, type Usage } from './transcript.js';

export interface PluginRun { skills: SkillRef[]; hooks: HookRunner; loop: LoopHooks | undefined; agent: LoopTool | null; place: SkillPlace }
export interface AgentBase { port: ModelPort; scratch: string; system: (own: string) => string; tools: () => LoopTool[] }

const START_SOURCE = 'startup';
const RESUME_SOURCE = 'resume';
const COMPACT_TRIGGER = 'auto';

export const sessionSource = (spec: Pick<RunSpec, 'sessionId'>): string => (spec.sessionId ? RESUME_SOURCE : START_SOURCE);

function loopHooksOf(hooks: HookRunner): LoopHooks {
  return {
    before: async (tool, input) => (await hooks.fire('PreToolUse', { tool_name: tool, tool_input: input }, tool)).blocked,
    after: async (tool, input, output, ok) => {
      const heard = await hooks.fire('PostToolUse', { tool_name: tool, tool_input: input, tool_response: { output, ok } }, tool);
      return [...heard.context, heard.blocked ?? ''].filter(Boolean).join('\n\n');
    },
    stopping: async (again) => {
      const heard = await hooks.fire('Stop', { stop_hook_active: again });
      return heard.blocked ?? (heard.context.length ? heard.context.join('\n\n') : null);
    },
    compacting: async () => { await hooks.fire('PreCompact', { trigger: COMPACT_TRIGGER }, COMPACT_TRIGGER); },
  };
}

const usageOf = (pulse: { input: number; tokens: number; cacheRead?: number; cacheWrite?: number }): Usage => ({ input: pulse.input, output: pulse.tokens, cacheRead: pulse.cacheRead ?? 0, cacheWrite: pulse.cacheWrite ?? 0 });

function agentStarter(spec: RunSpec, base: AgentBase, hooks: HookRunner, loop: LoopHooks | undefined) {
  return async (agent: PluginParts['agents'][number] | null, prompt: string, signal: AbortSignal): Promise<Started> => {
    const type = agent ? namespaced(agent) : GENERAL_AGENT;
    await hooks.fire('SubagentStart', { agent_type: type }, type);
    const tools = base.tools().filter((tool) => tool.name !== SUBAGENT_TOOL && (!agent?.tools.length || agent.tools.includes(tool.name)));
    const done: Started = { text: '', ok: false, spent: NO_USAGE };
    for await (const ev of runLoop({
      port: base.port, model: spec.model, effort: spec.effort, system: base.system(agent?.prompt ?? ''), tools, prompt: [{ type: 'text', text: prompt }],
      maxTurns: spec.maxTurns, signal, guard: spec.guard, after: spec.after, store: memoryStore(), scratch: base.scratch, sessionId: null, fork: false, taskId: null, hooks: loop,
    })) {
      if (ev.type === 'message') done.text = ev.text;
      else if (ev.type === 'pulse') done.spent = usageOf(ev.pulse);
      else if (ev.type === 'finished') { done.ok = ev.ok; if (!ev.ok) done.text = [done.text, ev.error ?? ''].filter(Boolean).join('\n\n'); }
    }
    await hooks.fire('SubagentStop', { agent_type: type, stop_hook_active: false, last_assistant_message: done.text }, type);
    return done;
  };
}

export function pluginRun(spec: RunSpec, shell: ShellPlace, base: AgentBase): PluginRun {
  const parts = spec.pluginParts ?? NO_PLUGIN_PARTS;
  const place: SkillPlace = { projectDir: spec.cwd, ...(spec.sessionId ? { sessionId: spec.sessionId } : {}), ...(spec.effort ? { effort: spec.effort } : {}) };
  const hooks = pluginHookRunner(parts.hooks, shell);
  if (spec.sessionId) hooks.boundTo(spec.sessionId);
  const loop = parts.hooks.length ? loopHooksOf(hooks) : undefined;
  const offered = parts.agents.length > 0 && !(spec.withoutTools ?? []).includes(SUBAGENT_TOOL);
  return { skills: writtenSkills(parts.skills, base.scratch, place), hooks, loop, agent: offered ? agentTool(parts.agents, agentStarter(spec, base, hooks, loop)) : null, place };
}

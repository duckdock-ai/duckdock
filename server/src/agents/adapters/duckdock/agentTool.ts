import { z } from 'zod';
import { m } from '../../../platform/i18n.js';
import { SUBAGENT_TOOL } from '../claudeSubagents.js';
import { namespaced, type PluginAgent } from '../pluginParts.js';
import type { LoopTool, ToolAnswer } from './loop.js';
import type { Usage } from './transcript.js';

export const GENERAL_AGENT = 'general-purpose';
const asked = z.object({ description: z.string().default(''), prompt: z.string().min(1), subagent_type: z.string().default(GENERAL_AGENT) });

export interface Started { text: string; ok: boolean; spent: Usage }
export type StartAgent = (agent: PluginAgent | null, prompt: string, signal: AbortSignal) => Promise<Started>;

export function agentTool(agents: PluginAgent[], start: StartAgent): LoopTool {
  const byName = new Map(agents.map((agent) => [namespaced({ name: agent.name, plugin: agent.plugin }), agent]));
  const names = [GENERAL_AGENT, ...byName.keys()];
  return {
    name: SUBAGENT_TOOL,
    guardName: SUBAGENT_TOOL,
    description: [
      'Start a sub-agent for a separate piece of work. It starts with a fresh context, works with the same tools and returns its final answer as the result.',
      'Available sub-agents (subagent_type):',
      ...[[GENERAL_AGENT, 'A general agent for searching and multi-step work'] as const, ...[...byName].map(([name, agent]) => [name, agent.description] as const)].map(([name, about]) => `- ${name}: ${about}`),
    ].join('\n'),
    inputSchema: {
      type: 'object',
      properties: {
        description: { type: 'string', description: 'A short title of the work, three to five words' },
        prompt: { type: 'string', description: 'The whole task for the sub-agent: it sees nothing of this conversation' },
        subagent_type: { type: 'string', enum: names, description: 'Which sub-agent does the work' },
      },
      required: ['prompt', 'subagent_type'],
    },
    input: z.record(z.string(), z.unknown()),
    parallel: true,
    run: async (input, signal): Promise<ToolAnswer> => {
      const call = asked.parse(input);
      if (!names.includes(call.subagent_type)) return { text: m().noSubagent(call.subagent_type, names), isError: true };
      const done = await start(byName.get(call.subagent_type) ?? null, call.prompt, signal);
      return { text: done.text, isError: !done.ok, spent: done.spent };
    },
  };
}


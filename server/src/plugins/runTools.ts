import { z } from 'zod';
import { agentActor, commandNamed } from '../platform/command.js';
import { addRunToolSource } from '../flows/extensionPoints.js';
import type { McpTool } from '../flows/bridge.js';
import type { ToolContext } from '../knowledge/memory.js';
import { fitsRun, pluginToolsFor, toolAnswer, withinTime } from './tools.js';

const objectSchema = z.object({ type: z.literal('object'), properties: z.record(z.string(), z.unknown()), required: z.array(z.string()).optional() });

addRunToolSource((ctx): McpTool<ToolContext>[] => pluginToolsFor('task').flatMap((entry) => {
  const command = commandNamed(entry.command);
  const schema = objectSchema.safeParse(command?.shape());
  if (!command || !schema.success || !fitsRun(entry, command.effect, ctx)) return [];
  return [{ name: entry.mcpName, description: command.description, effect: command.effect, inputSchema: schema.data, run: async (args, run) => toolAnswer(await withinTime(Promise.resolve(command.run(args, agentActor(run))), entry.mcpName)) }];
}));

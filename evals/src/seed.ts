import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { command, read, type Instance } from './duckdock.js';
import { InfraError } from './lib/shell.js';

export const seedShape = z.object({ title: z.string().default(''), commands: z.array(z.object({ command: z.string(), input: z.unknown() })) });
export type Seed = z.infer<typeof seedShape>;
const named = z.object({ id: z.string(), name: z.string() });
const namesShape = z.object({ agents: z.array(named), pipelines: z.array(named) });
const agentName = z.object({ $agent: z.string() });
const pipelineName = z.object({ $pipeline: z.string() });
const projectMark = z.object({ $project: z.literal(true) });

export interface Names { agents: Map<string, string>; pipelines: Map<string, string>; projectId: string }
const found = (map: Map<string, string>, name: string, what: string): string => {
  const id = map.get(name);
  if (!id) throw new InfraError(`the seed names ${what} "${name}", which this DuckDock does not have`);
  return id;
};

export function resolveSeed(value: unknown, names: Names): unknown {
  if (Array.isArray(value)) return value.map((one) => resolveSeed(one, names));
  if (!value || typeof value !== 'object') return value;
  const agent = agentName.safeParse(value);
  if (agent.success) return found(names.agents, agent.data.$agent, 'the agent');
  const pipeline = pipelineName.safeParse(value);
  if (pipeline.success) return found(names.pipelines, pipeline.data.$pipeline, 'the pipeline');
  if (projectMark.safeParse(value).success) return names.projectId;
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, resolveSeed(one, names)]));
}

export const readSeed = (file: string): Seed => seedShape.parse(JSON.parse(readFileSync(file, 'utf8')));

export async function applySeed(instance: Instance, projectId: string, seed: Seed): Promise<void> {
  const state = await read(instance, '/api/state', namesShape);
  const names: Names = { agents: new Map(state.agents.map((a) => [a.name, a.id])), pipelines: new Map(state.pipelines.map((p) => [p.name, p.id])), projectId };
  for (const step of seed.commands) await command(instance, step.command, resolveSeed(step.input, names), z.unknown());
}

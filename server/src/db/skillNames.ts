import { z } from 'zod';
import { listOf, readJson } from '../platform/stored.js';
import type { Stage } from '../shapes/pipeline.shared.js';
import { listAgents } from './agents.js';
import { listPipelines } from './pipelines.js';

export function skillNames(raw: unknown): string[] {
  return [...new Set(readJson(raw, listOf(z.string()), []).map((x) => x.trim()).filter(Boolean))];
}

const stageSkills = (stages: Stage[]): string[] => stages.flatMap((stage) => [...(stage.skills ?? []), ...stageSkills(stage.members ?? [])]);

export const referencedSkills = (): Set<string> => new Set([
  ...listAgents().flatMap((agent) => skillNames(agent.skills)),
  ...listPipelines().flatMap((pipeline) => stageSkills(pipeline.stages)),
]);

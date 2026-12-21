import { z } from 'zod';
import type { Project } from '../db.js';
import { run as execute, type Actor, type Command } from '../platform/command.js';
import type { McpTool } from '../flows/bridge.js';
import { mapArea, mapBuild, mapDiff, mapExplain, mapImpact, mapPath, mapSearch, mapStatus, mapTour } from '../map/mapCommands.js';
import { taskCodeReach } from '../tasks/overlapCommands.js';

type Outside = Extract<Actor, { kind: 'external' }>;
const PROJECT_FIELD = 'project_id';
const PROJECT_ASKED = { type: 'string', description: 'Project name or id; may be left out when DuckDock has one project' };

export function projectCommandTool<I>(name: string, command: Command<I, unknown>, projectOf: (ref: unknown) => Project): McpTool<Outside> {
  const asked = z.toJSONSchema(command.input, { io: 'input' });
  const properties = Object.fromEntries(Object.entries(asked.properties ?? {}).filter(([key]) => key !== PROJECT_FIELD));
  return {
    name,
    effect: command.effect,
    description: command.description,
    inputSchema: { type: 'object', properties: { project: PROJECT_ASKED, ...properties }, required: (asked.required ?? []).filter((key) => key !== PROJECT_FIELD) },
    run: async ({ project, ...rest }, author) => JSON.stringify(await execute(command, { ...rest, [PROJECT_FIELD]: projectOf(project).id }, author)),
  };
}

export function commandTool<I>(name: string, command: Command<I, unknown>): McpTool<Outside> {
  const asked = z.toJSONSchema(command.input, { io: 'input' });
  return {
    name,
    effect: command.effect,
    description: command.description,
    inputSchema: { type: 'object', properties: asked.properties ?? {}, required: asked.required ?? [] },
    run: async (args, author) => JSON.stringify(await execute(command, args, author)),
  };
}

export const mapTools = (projectOf: (ref: unknown) => Project): McpTool<Outside>[] => [
  projectCommandTool('map_status', mapStatus, projectOf),
  projectCommandTool('map_search', mapSearch, projectOf),
  projectCommandTool('map_area', mapArea, projectOf),
  projectCommandTool('map_explain', mapExplain, projectOf),
  projectCommandTool('map_path', mapPath, projectOf),
  projectCommandTool('map_impact', mapImpact, projectOf),
  projectCommandTool('map_diff', mapDiff, projectOf),
  projectCommandTool('map_tour', mapTour, projectOf),
  projectCommandTool('map_build', mapBuild, projectOf),
  commandTool('map_overlap', taskCodeReach),
];

import { z } from 'zod';
import { getProject } from '../db.js';
import { CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { findingsOf } from '../models/projectGraph.js';
import { FINDING } from '../models/codeGraph.shared.js';
import { mapStampOf, mapStatusOf, storedProjectGraph } from './mapGraph.js';
import { mapReady, queueMapPass } from './mapQueue.js';
import { mapIndexOf } from './mapIndex.js';
import { searchMap } from './mapSearch.js';
import { areaCard, areaIdOf, areasOverview } from './mapArea.js';
import { alternativesOf, explainNode, resolveNode } from './mapExplain.js';

const MAX_QUERY_CHARS = 200;
const MAX_PLACE_CHARS = 300;
const SEARCH_LIMIT = { min: 1, max: 30, fallback: 10 };
const SEARCH_BUDGET = { min: 200, max: 6000, fallback: 2000 };
const AREA_BUDGET = { min: 200, max: 4000, fallback: 1500 };
const EXPLAIN_BUDGET = { min: 200, max: 3000, fallback: 1200 };
const NODE_KINDS = ['file', 'function', 'method', 'class', 'value', 'built', 'top'] as const;
const budgetOf = (range: { min: number; max: number; fallback: number }) => z.number().int().min(range.min).max(range.max).default(range.fallback);
const project = (id: string) => { const found = getProject(id); if (!found) throw new CommandError('not_found', m().projectMissing); return found; };

async function ready(projectId: string) {
  const found = project(projectId);
  await mapReady(projectId);
  return { found, index: await mapIndexOf(projectId), stamp: await mapStampOf(found) };
}

export const mapStatus = define({
  name: 'map.status',
  effect: 'read',
  description: "The state of a project's code map: the commit of the base branch it was built from, how far the base has moved since (`behind`, `freshness`), the files and areas it holds, files it could not read with the reason, languages it has no reader for, and the progress of a build that is running. The map describes the base branch, never a task's own changes.",
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }) => mapStatusOf(project(project_id)),
});

export const mapBuild = define({
  name: 'map.build',
  effect: 'write',
  description: "Update a project's code map from its base branch now, instead of waiting for the next merge. Only files that changed since the last build are read again; `full: true` reads every file. It runs in the background: map.status shows the progress.",
  input: z.object({ project_id: z.string(), full: z.boolean().optional() }),
  run: ({ project_id, full }) => {
    project(project_id);
    queueMapPass(project_id, full === true);
    return { queued: true };
  },
});

export const mapSearch = define({
  name: 'map.search',
  effect: 'read',
  description: "Find where something lives in a project's code by words: names of functions, classes, files and folders, camelCase and snake_case split, small typos forgiven. Each hit gives its place (`where`, path:line), its first line, its area and why it matched; `near` lists the code linked to the best hits (calls, imports, the file that holds it). Tests come after the code they test unless the words ask for tests. `kind` narrows to files or one kind of declaration, `area` to one area or folder. Answers fit `budget` tokens; `cut` says how many rows did not fit. The map shows the base branch, not your own edits.",
  input: z.object({ project_id: z.string(), query: z.string().trim().min(1).max(MAX_QUERY_CHARS), kind: z.enum(NODE_KINDS).optional(), area: z.string().trim().max(MAX_PLACE_CHARS).optional(), limit: z.number().int().min(SEARCH_LIMIT.min).max(SEARCH_LIMIT.max).default(SEARCH_LIMIT.fallback), budget: budgetOf(SEARCH_BUDGET) }),
  run: async ({ project_id, query, kind, area, limit, budget }) => {
    const { index, stamp } = await ready(project_id);
    const found = searchMap(index, { query, kind, area, limit, budget });
    return { stamp, ...found, ...(found.more ? { next: `map.search with a larger limit or narrower words shows ${found.more} more` } : {}) };
  },
});

export const mapArea = define({
  name: 'map.area',
  effect: 'read',
  description: "An area of a project's code (the folder under a package's src, or the top folder) and what links it to the rest. Without `area`: every area with its size, the links between areas with the number of calls, and the findings (`loop`, two areas using each other; `ring`, three or more in a circle; `upside`, a settled area using a far less settled one; `hub`, a declaration many use; `wide`, a function using many; `unused`; `large`); `findings` set to a kind lists all of it. With `area` (an area id, a folder or a file): its files with their declarations, entry points, the areas that call into it and that it calls with a sample of each, its tests and its findings. Findings become work grouped by place, never a task per finding. `depth: 0` leaves the links out.",
  input: z.object({ project_id: z.string(), area: z.string().trim().max(MAX_PLACE_CHARS).optional(), depth: z.number().int().min(0).max(1).default(1), findings: z.enum(FINDING).optional(), budget: budgetOf(AREA_BUDGET) }),
  run: async ({ project_id, area, depth, findings, budget }) => {
    const { index, stamp } = await ready(project_id);
    const graph = await storedProjectGraph(project_id);
    if (findings) return { stamp, ...findingsOf(graph, findings) };
    if (!area) return { stamp, ...areasOverview(graph, budget) };
    const id = areaIdOf(index, area);
    if (!id) throw new CommandError('not_found', m().mapPlaceMissing(area));
    return { stamp, ...areaCard(index, graph, { area: id, depth, budget }) };
  },
});

export const mapExplain = define({
  name: 'map.explain',
  effect: 'read',
  description: "One place in a project's code and its links: `node` is a declaration (`path#name` or `path:name`), a file path or a unique name. It gives its place, first line and area, what it contains, what it uses and what uses it (with how each link was found: `extracted` from the compiler or the parser, `inferred` by name), the tests that reach it, the last commit that changed its file, and `read`: the lines to open. When the name is not unique it answers `alts` to choose from. The map shows the base branch, not your own edits.",
  input: z.object({ project_id: z.string(), node: z.string().trim().min(1).max(MAX_PLACE_CHARS), budget: budgetOf(EXPLAIN_BUDGET) }),
  run: async ({ project_id, node, budget }) => {
    const { found, index, stamp } = await ready(project_id);
    const target = resolveNode(index, node);
    if (!target) return { stamp, found: false as const, alts: alternativesOf(index, node) };
    return { stamp, found: true as const, ...await explainNode(index, target, { root: found.repo_path, branch: found.base_branch, budget }) };
  },
});

export const projectCodeWhole = define({
  name: 'project.code_whole',
  effect: 'read',
  lead: 'never',
  description: "Every declaration of a project's code and every use between them, with the findings, from the code map of the base branch. It is large: the interface draws the project map from it. An agent asks map.search, map.area and map.explain instead.",
  input: z.object({ project_id: z.string() }),
  run: async ({ project_id }) => { project(project_id); return storedProjectGraph(project_id); },
});

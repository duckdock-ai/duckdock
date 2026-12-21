import { z } from 'zod';
import { m } from '../platform/i18n.js';
import { findingsOf } from '../models/projectGraph.js';
import { FINDING } from '../models/codeGraph.shared.js';
import { mapStampOf, mapStatusOf, storedProjectGraph } from './mapGraph.js';
import { mapReady, queueMapPass } from './mapQueue.js';
import { mapIndexOf } from './mapIndex.js';
import { searchMap } from './mapSearch.js';
import { areaCard, areaIdOf, areasOverview } from './mapArea.js';
import { alternativesOf, explainNode, resolveNode } from './mapExplain.js';
import { pathAnswer, PATH_EDGES } from './mapPath.js';
import { impactOf } from './mapImpact.js';
import { diffOf } from './mapDiff.js';
import { getProject, getTask, mapLessonFiles, mapStateOf, markMapSeen, seenHeadOf, type MapNodeRow } from '../db.js';
import { CommandError, define, personOf, type Actor } from '../platform/command.js';
import { missingOf } from './mapBuild.js';
import { taskDiff } from '../platform/git.js';
import { pathsOf } from '../models/changeMap.js';
import { reachableTask } from '../people/taskAccess.js';
import type { MapIndex } from './mapIndex.js';
import { DIAGRAM_KIND, flowsOf } from './mapDiagram.js';
import { drawMapDiagram } from './mapDiagramPages.js';
import { derivedTour, ONBOARD } from './mapTour.js';
import { lessonCost, readLesson, writeLesson } from './mapLesson.js';
import { MAP_NODE } from './mapShapes.shared.js';

const MAX_QUERY_CHARS = 200;
const LESSON_STATE = { fresh: 'fresh', stale: 'stale' } as const;
const TOUR_BUDGET = { min: 200, max: 3500, fallback: 1500 };
const MAX_STEP = 12;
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
  description: "Find where something lives in a project's code by words: names of functions, classes, files and folders, camelCase and snake_case split, small typos forgiven. Each hit gives its place (`where`, path:line), its first line, its area and why it matched; `near` lists the code linked to the best hits (calls, imports, the file that holds it). Tests come after the code they test unless the words ask for tests. `kind` narrows to files or one kind of declaration, `area` to one area or folder. Answers fit `budget` tokens; `cut` says how many rows did not fit. The map shows the base branch, not your own edits. `strong: true` keeps only exact and prefix matches and close ones, for counting.",
  input: z.object({ project_id: z.string(), query: z.string().trim().min(1).max(MAX_QUERY_CHARS), kind: z.enum(NODE_KINDS).optional(), area: z.string().trim().max(MAX_PLACE_CHARS).optional(), limit: z.number().int().min(SEARCH_LIMIT.min).max(SEARCH_LIMIT.max).default(SEARCH_LIMIT.fallback), budget: budgetOf(SEARCH_BUDGET), strong: z.boolean().default(false) }),
  run: async ({ project_id, query, kind, area, limit, budget, strong }) => {
    const { index, stamp } = await ready(project_id);
    const found = searchMap(index, { query, kind, area, limit, budget, strong });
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
  description: "One place in a project's code and its links: `node` is a declaration (`path#name` or `path:name`), a file path or a unique name. It gives its place, first line and area, what it contains, what it uses and what uses it (with how each link was found: `extracted` from the compiler or the parser, `inferred` by name), the tests that reach it, the last commit that changed its file, and `read`: the lines to open; a file with a lesson written gives `lesson` (`fresh`, or `stale` when the file changed since). When the name is not unique it answers `alts` to choose from. The map shows the base branch, not your own edits.",
  input: z.object({ project_id: z.string(), node: z.string().trim().min(1).max(MAX_PLACE_CHARS), budget: budgetOf(EXPLAIN_BUDGET) }),
  run: async ({ project_id, node, budget }) => {
    const { found, index, stamp } = await ready(project_id);
    const target = resolveNode(index, node);
    if (!target) return { stamp, found: false as const, alts: alternativesOf(index, node) };
    const lesson = target.kind === MAP_NODE.file ? readLesson(project_id, target.file) : null;
    return { stamp, found: true as const, ...await explainNode(index, target, { root: found.repo_path, branch: found.base_branch, budget }), ...(lesson ? { lesson: lesson.stale ? LESSON_STATE.stale : LESSON_STATE.fresh } : {}) };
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

const PATH_BUDGET = { min: 200, max: 2000, fallback: 800 };
const IMPACT_BUDGET = { min: 200, max: 6000, fallback: 2500 };
const DIFF_BUDGET = { min: 200, max: 5000, fallback: 2000 };
const HOPS = { min: 1, max: 10, fallback: 8 };
const DEPTH = { min: 1, max: 4, fallback: 2 };
const MAX_TARGETS = 20;
const VISIT = 'visit';
const TASK_PREFIX = 'task:';
const OPERATOR_PERSON = 'operator';

function nodeOrThrow(index: MapIndex, asked: string): MapNodeRow {
  const node = resolveNode(index, asked);
  if (!node) throw new CommandError('not_found', m().mapPlaceMissing(asked));
  return node;
}

export const mapPath = define({
  name: 'map.path',
  effect: 'read',
  description: "How one place in a project's code reaches another: the shortest chain of calls and imports from `from` to `to` (each a declaration `path#name`, a file or a unique name), each hop with the link that joins it. Links are followed in their direction unless `directed: false`; `via` limits the kinds of links. When there is no path it says how far each side reaches and whether a path exists ignoring direction.",
  input: z.object({ project_id: z.string(), from: z.string().trim().min(1).max(MAX_PLACE_CHARS), to: z.string().trim().min(1).max(MAX_PLACE_CHARS), via: z.array(z.enum(PATH_EDGES)).optional(), directed: z.boolean().default(true), max_hops: z.number().int().min(HOPS.min).max(HOPS.max).default(HOPS.fallback), budget: budgetOf(PATH_BUDGET) }),
  run: async ({ project_id, from, to, via, directed, max_hops }) => {
    const { index, stamp } = await ready(project_id);
    const ask = { from: nodeOrThrow(index, from).id, to: nodeOrThrow(index, to).id, via: new Set<string>(via ?? PATH_EDGES), directed, maxHops: max_hops };
    return { stamp, ...pathAnswer(index, ask) };
  },
});

async function taskTargets(index: MapIndex, taskId: string, actor: Actor): Promise<MapNodeRow[]> {
  const task = reachableTask(taskId, actor);
  const files = pathsOf(await taskDiff(project(task.project_id), task));
  return files.flatMap((file) => { const node = index.nodes.get(`file:${file}`); return node ? [node] : []; });
}

export const mapImpact = define({
  name: 'map.impact',
  effect: 'read',
  description: "What a change would touch: from `targets` (declarations, files or areas) or the files a task changed (`task_id`), the code that calls or imports them up to `depth` steps back, grouped by area with the nearest distance, the tests that reach them, `write_scope_hint` (the folders of the targets themselves) and `check_also` (other areas to check). Use it before changing an exported function and when writing a task's write_scope: dependents belong in check_also, not in the write scope. `ids: true` adds every dependent's id (for drawing).",
  input: z.object({ project_id: z.string(), targets: z.array(z.string().trim().min(1).max(MAX_PLACE_CHARS)).max(MAX_TARGETS).optional(), task_id: z.string().optional(), depth: z.number().int().min(DEPTH.min).max(DEPTH.max).default(DEPTH.fallback), tests: z.boolean().default(true), budget: budgetOf(IMPACT_BUDGET), ids: z.boolean().default(false) }),
  run: async ({ project_id, targets, task_id, depth, tests, budget, ids }, actor) => {
    const { index, stamp } = await ready(project_id);
    const areaNodes = (asked: string) => { const area = areaIdOf(index, asked); return area && !resolveNode(index, asked) ? [...index.nodes.values()].filter((node) => node.area === area && node.kind === 'file') : [nodeOrThrow(index, asked)]; };
    const chosen = task_id ? await taskTargets(index, task_id, actor) : (targets ?? []).flatMap(areaNodes);
    if (!chosen.length) throw new CommandError('invalid', m().mapImpactNoTargets);
    return { stamp, ...impactOf(index, { targets: chosen, depth, tests, budget, ids, missing: missingOf(mapStateOf(project_id)?.missing ?? '') }) };
  },
});

const personKey = (actor: Actor) => personOf(actor)?.id ?? OPERATOR_PERSON;

async function sinceOf(projectId: string, asked: string, actor: Actor): Promise<string> {
  if (asked === VISIT) return seenHeadOf(projectId, personKey(actor)) ?? mapStateOf(projectId)?.first_head ?? '';
  if (!asked.startsWith(TASK_PREFIX)) return asked;
  const task = getTask(asked.slice(TASK_PREFIX.length));
  if (!task) throw new CommandError('not_found', m().taskNotFound);
  return task.start_commit;
}

export const mapDiff = define({
  name: 'map.diff',
  effect: 'read',
  description: "What changed in a project's code on the base branch since a point: `since` is a commit, `visit` (the last time this person marked the map seen) or `task:<id>` (the commit the task started from). It gives the number of commits and files, the areas with the declarations added, changed and removed, and a sample of each. `files_only` says the map has no record of declarations that far back, so only files are listed. `ids: true` adds the id of every added or changed declaration and file (for drawing).",
  input: z.object({ project_id: z.string(), since: z.string().trim().min(1).max(MAX_PLACE_CHARS).default(VISIT), budget: budgetOf(DIFF_BUDGET), ids: z.boolean().default(false) }),
  run: async ({ project_id, since, budget, ids }, actor) => {
    const found = project(project_id);
    await mapReady(project_id);
    const stamp = await mapStampOf(found);
    const state = mapStateOf(project_id);
    const from = await sinceOf(project_id, since, actor);
    if (!from) throw new CommandError('invalid', m().mapNothingSeen);
    return { stamp, ...await diffOf({ projectId: project_id, root: found.repo_path, since: from, until: state?.head ?? found.base_branch, firstHead: state?.first_head ?? '', budget, ids }) };
  },
});

export const mapSeen = define({
  name: 'map.seen',
  effect: 'write',
  description: "Mark that the person has seen a project's code map as it is now; map.diff with since `visit` later shows what changed after this point.",
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }, actor) => {
    project(project_id);
    const head = mapStateOf(project_id)?.head ?? '';
    if (!head) throw new CommandError('conflict', m().mapNotBuilt);
    markMapSeen(project_id, personKey(actor), head);
    return { seen: head };
  },
});

export const mapFlows = define({
  name: 'map.flows',
  effect: 'read',
  description: "The main flows of a project's code, found from the map without a model: declarations nothing else calls (entry points) that call the most code, with how many steps their flow has. map.diagram with kind flow draws one.",
  input: z.object({ project_id: z.string() }),
  run: async ({ project_id }) => { const { index, stamp } = await ready(project_id); return { stamp, flows: flowsOf(index) }; },
});

export const mapDiagram = define({
  name: 'map.diagram',
  effect: 'write',
  description: "Draw part of a project's code map as a diagram page in its knowledge: `areas` (the most connected areas and the uses between them, grouped by top folder), `groups` (the top folders), `area` with `target` an area (its files and the areas they use or are used by) or `flow` with `target` a declaration (what it calls, up to twelve steps). The page is redrawn after every update of the map and keeps the positions a person gave its boxes; changes made to it by hand are replaced.",
  input: z.object({ project_id: z.string(), kind: z.enum(Object.values(DIAGRAM_KIND)), target: z.string().trim().max(MAX_PLACE_CHARS).default('') }),
  run: async ({ project_id, kind, target }) => {
    project(project_id);
    await mapReady(project_id);
    const page = await drawMapDiagram({ projectId: project_id, kind, target });
    if (!page) throw new CommandError('not_found', m().mapDiagramMissing(target));
    return { page_id: page.id, title: page.title };
  },
});
export const mapTour = define({
  name: 'map.tour',
  effect: 'read',
  description: "A reading order through a project's code, built from the map without a model: up to twelve steps, one area each, from the areas where work enters (they call much more than they are called) down to the ones they use. Each step has its area, a line on its size and links, and up to three files to `read` first (`lesson` names those with a lesson written). `goal` is `onboard` (the default: the entry areas, then the most connected ones), `area:<id>` (that area, what it uses, then what calls into it) or words (the areas those words find and what they use). `step` returns one step. The map shows the base branch, not your own edits.",
  input: z.object({ project_id: z.string(), goal: z.string().trim().max(MAX_QUERY_CHARS).default(ONBOARD), step: z.number().int().min(1).max(MAX_STEP).optional(), budget: budgetOf(TOUR_BUDGET) }),
  run: async ({ project_id, goal, step, budget }) => {
    const { found, index, stamp } = await ready(project_id);
    return { stamp, ...derivedTour(index, { goal, step, budget, lessons: mapLessonFiles(project_id), words: { project: found.name, rootFiles: m().mapRootFiles } }) };
  },
});

const lessonInput = z.object({ project_id: z.string(), file: z.string().trim().min(1).max(MAX_PLACE_CHARS) });

export const mapLesson = define({
  name: 'map.lesson',
  effect: 'read',
  description: "The lesson written for one file of a project's code map: an overview and the parts of the file, each tied to its lines. `stale` says the file changed after the lesson was written. `lesson: null` when none is written, with `cost`: the tokens a lesson would read and whether the file fits; map.lesson_write writes one.",
  input: lessonInput,
  run: async ({ project_id, file }) => { const found = project(project_id); const lesson = readLesson(project_id, file); return lesson ? { lesson } : { lesson, cost: await lessonCost(found, file) }; },
});

export const mapLessonWrite = define({
  name: 'map.lesson_write',
  effect: 'write',
  lead: 'ask',
  description: "Write the lesson for one file of a project's code map with the small model of the code map lessons role: it reads the file from the base branch (up to 8,000 tokens) and keeps an overview and up to ten parts tied to lines that exist in the file. It is paid: ask the person first.",
  input: lessonInput,
  run: async ({ project_id, file }) => { const found = project(project_id); await mapReady(project_id); return { lesson: await writeLesson(found, file) }; },
});

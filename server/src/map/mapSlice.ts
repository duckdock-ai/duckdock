import { mapStateOf, taskBrief, type MapNodeRow, type Project, type Task } from '../db.js';
import { m } from '../platform/i18n.js';
import { scopePaths } from '../shapes/touched.shared.js';
import { mapIndexOf, type MapIndex } from './mapIndex.js';
import { mapStampOf } from './mapGraph.js';
import { impactOf } from './mapImpact.js';
import { missingOf } from './mapBuild.js';
import { mapReady } from './mapQueue.js';
import { TEST_PLACE, headOf } from './mapSearch.js';
import { estimateTokens } from './budget.js';
import { FILE_ID_PREFIX, MAP_NODE, MAP_STATUS } from './mapShapes.shared.js';

export const SLICE_TOKENS = 800;
const SEARCHED = 40;
const FILE_SHARE = 0.25;
export const MAX_FILES = 8;
const PLACES_PER_FILE = 4;
const USERS_SHOWN = 3;
const SHOWN_TESTS = 5;
const SHORT_HEAD = 7;
const IMPACT_DEPTH = 2;
const IMPACT_BUDGET = 1500;
const USE_EDGES = new Set(['calls', 'imports', 'inherits', 'implements']);

export interface SliceAsk { words: string; scope: string[]; tasksByArea: Map<string, string[]> }
interface RankedFile { file: string; area: string; score: number; hits: Map<string, number> }

function rankedFiles(index: MapIndex, words: string): RankedFile[] {
  const ranked = new Map<string, RankedFile>();
  for (const hit of index.search.search(words, { limit: SEARCHED })) {
    const node = index.nodes.get(hit.nodeId);
    if (!node) continue;
    const relevance = 1 - hit.score;
    const one = ranked.get(node.file) ?? { file: node.file, area: node.area, score: 0, hits: new Map<string, number>() };
    one.score += relevance;
    if (node.kind === MAP_NODE.symbol) one.hits.set(node.id, relevance);
    ranked.set(node.file, one);
  }
  const best = Math.max(0, ...[...ranked.values()].map((one) => one.score));
  const kept = [...ranked.values()].filter((one) => one.score >= best * FILE_SHARE).sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
  return [...kept.filter((one) => !TEST_PLACE.test(one.file)), ...kept.filter((one) => TEST_PLACE.test(one.file))].slice(0, MAX_FILES);
}

function placesOf(index: MapIndex, ranked: RankedFile): MapNodeRow[] {
  const declared = (index.files.get(ranked.file) ?? []).filter((node) => node.kind === MAP_NODE.symbol);
  const hit = declared.filter((node) => ranked.hits.has(node.id)).sort((a, b) => (ranked.hits.get(b.id) ?? 0) - (ranked.hits.get(a.id) ?? 0));
  const chosen = hit.length ? hit : declared;
  return chosen.slice(0, PLACES_PER_FILE).sort((a, b) => a.line - b.line);
}

function usersOf(index: MapIndex, file: string): string[] {
  const own = new Set((index.files.get(file) ?? []).map((node) => node.id));
  const users = new Set<string>();
  for (const edge of index.incidentEdges(own)) {
    if (!USE_EDGES.has(edge.kind) || !own.has(edge.to_id)) continue;
    const from = index.nodes.get(edge.from_id)?.file;
    if (from && from !== file) users.add(from);
  }
  const sorted = [...users].sort();
  return [...sorted.filter((one) => !TEST_PLACE.test(one)), ...sorted.filter((one) => TEST_PLACE.test(one))];
}

function fileBlock(index: MapIndex, ranked: RankedFile, tasksByArea: Map<string, string[]>): string {
  const users = usersOf(index, ranked.file);
  const shown = users.slice(0, USERS_SHOWN).join(', ') + (users.length > USERS_SHOWN ? ` +${users.length - USERS_SHOWN}` : '');
  const head = m().contextMapFile(ranked.file, ranked.area, shown, (tasksByArea.get(ranked.area) ?? []).join(', '));
  return [head, ...placesOf(index, ranked).map((node) => m().contextMapPlace(node.line, headOf(node) || node.name))].join('\n');
}

function testsLine(index: MapIndex, projectId: string, files: string[]): string {
  const targets = files.flatMap((file) => { const node = index.nodes.get(`${FILE_ID_PREFIX}${file}`); return node && !TEST_PLACE.test(file) ? [node] : []; });
  if (!targets.length) return '';
  const tests = impactOf(index, { targets, depth: IMPACT_DEPTH, tests: true, budget: IMPACT_BUDGET, missing: missingOf(mapStateOf(projectId)?.missing ?? '') }).tests;
  return tests.length ? m().contextMapTests(tests.slice(0, SHOWN_TESTS).join(', ')) : '';
}

function scopeTargets(index: MapIndex, scope: string[]): MapNodeRow[] {
  return scope.flatMap((path) => {
    const file = index.nodes.get(`${FILE_ID_PREFIX}${path}`);
    if (file) return [file];
    return [...index.nodes.values()].filter((node) => node.kind === MAP_NODE.file && node.file.startsWith(`${path.replace(/\/$/, '')}/`));
  });
}

function scopeLine(index: MapIndex, projectId: string, scope: string[]): string {
  const targets = scopeTargets(index, scope);
  if (!targets.length) return '';
  const impact = impactOf(index, { targets, depth: IMPACT_DEPTH, tests: true, budget: IMPACT_BUDGET, missing: missingOf(mapStateOf(projectId)?.missing ?? '') });
  return m().contextMapScope(impact.touches.areas.map((area) => area.id).join(', ') || '-', impact.tests.slice(0, SHOWN_TESTS).join(', ') || '-');
}

export async function mapSlice(project: Project, ask: SliceAsk): Promise<string> {
  await mapReady(project.id);
  const state = mapStateOf(project.id);
  if (!state?.built_at) return '';
  const index = await mapIndexOf(project.id);
  const stamp = await mapStampOf(project);
  const head = state.head.slice(0, SHORT_HEAD);
  const ranked = ask.words.trim() ? rankedFiles(index, ask.words) : [];
  const fixed = [
    stamp.behind > 0 || state.status !== MAP_STATUS.ready ? m().contextMapStamp(head, stamp.behind, state.status) : '',
    scopeLine(index, project.id, ask.scope),
  ].filter(Boolean);
  const blocks = ranked.map((one) => fileBlock(index, one, ask.tasksByArea));
  const compose = (count: number): string => {
    if (!count && !fixed.length) return '';
    const tests = testsLine(index, project.id, ranked.slice(0, count).map((one) => one.file));
    return m().contextMap(head, [...fixed, ...blocks.slice(0, count), tests].filter(Boolean).join('\n'));
  };
  for (let count = blocks.length; count > 0; count -= 1) {
    const text = compose(count);
    if (estimateTokens(text) <= SLICE_TOKENS) return text;
  }
  return compose(0);
}

export const taskWords = (task: Pick<Task, 'title' | 'description' | 'brief'>): string => {
  const brief = taskBrief(task);
  return [task.title, task.description, brief.objective, brief.deliver, brief.scope].filter(Boolean).join('\n');
};

const mapUnavailable = (): string => '';
export const taskMapSlice = (task: Task, project: Project, tasksByArea: Map<string, string[]> = new Map()): Promise<string> =>
  mapSlice(project, { words: taskWords(task), scope: scopePaths(taskBrief(task).scope), tasksByArea }).catch(mapUnavailable);

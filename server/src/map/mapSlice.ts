import { mapStateOf, type MapNodeRow, type Project } from '../db.js';
import { m } from '../platform/i18n.js';
import { mapIndexOf, type MapIndex } from './mapIndex.js';
import { mapStampOf } from './mapGraph.js';
import { impactOf } from './mapImpact.js';
import { missingOf } from './mapBuild.js';
import { estimateTokens, truncate } from './budget.js';
import { FILE_ID_PREFIX, MAP_NODE, MAP_STATUS } from './mapShapes.shared.js';

const SLICE_TOKENS = 600;
const TOP_AREAS = 3;
const KEY_FILES = 3;
const SEARCHED = 30;
const SHOWN_TESTS = 5;
const SHORT_HEAD = 7;
const IMPACT_DEPTH = 2;
const IMPACT_BUDGET = 1500;

export interface SliceAsk { words: string; scope: string[]; tasksByArea: Map<string, string[]> }

function areasFor(index: MapIndex, words: string): { area: string; files: string[] }[] {
  const scored = new Map<string, { score: number; files: Map<string, number> }>();
  for (const hit of index.search.search(words, { limit: SEARCHED })) {
    const node = index.nodes.get(hit.nodeId);
    if (!node) continue;
    const area = scored.get(node.area) ?? { score: 0, files: new Map<string, number>() };
    area.score += 1 - hit.score;
    area.files.set(node.file, (area.files.get(node.file) ?? 0) + 1);
    scored.set(node.area, area);
  }
  return [...scored].sort((a, b) => b[1].score - a[1].score).slice(0, TOP_AREAS).map(([area, found]) => ({ area, files: [...found.files].sort((a, b) => b[1] - a[1]).slice(0, KEY_FILES).map(([file]) => file) }));
}

function scopeTargets(index: MapIndex, scope: string[]): MapNodeRow[] {
  return scope.flatMap((path) => {
    const file = index.nodes.get(`${FILE_ID_PREFIX}${path}`);
    if (file) return [file];
    const inside = [...index.nodes.values()].filter((node) => node.kind === MAP_NODE.file && node.file.startsWith(`${path.replace(/\/$/, '')}/`));
    return inside;
  });
}

function scopeLine(index: MapIndex, projectId: string, scope: string[]): string {
  const targets = scopeTargets(index, scope);
  if (!targets.length) return '';
  const impact = impactOf(index, { targets, depth: IMPACT_DEPTH, tests: true, budget: IMPACT_BUDGET, missing: missingOf(mapStateOf(projectId)?.missing ?? '') });
  return m().contextMapScope(impact.touches.areas.map((area) => area.id).join(', ') || '-', impact.tests.slice(0, SHOWN_TESTS).join(', ') || '-');
}

export async function mapSlice(project: Project, ask: SliceAsk): Promise<string> {
  const state = mapStateOf(project.id);
  if (!state?.built_at) return '';
  const index = await mapIndexOf(project.id);
  const stamp = await mapStampOf(project);
  const lines: string[] = [];
  if (stamp.behind > 0 || state.status !== MAP_STATUS.ready) lines.push(m().contextMapStamp(state.head.slice(0, SHORT_HEAD), stamp.behind, state.status));
  for (const found of ask.words.trim() ? areasFor(index, ask.words) : []) {
    const tasks = ask.tasksByArea.get(found.area) ?? [];
    lines.push(m().contextMapArea(found.area, found.files.join(', '), tasks.join(', ')));
  }
  const scoped = scopeLine(index, project.id, ask.scope);
  if (scoped) lines.push(scoped);
  if (!lines.length) return '';
  const text = m().contextMap(lines.join('\n'));
  return estimateTokens(text) > SLICE_TOKENS ? truncate(text, SLICE_TOKENS) : text;
}

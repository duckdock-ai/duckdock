import { getMemory, getProject, listMemory, mapStateOf, saveMemory, setPageData, type MemoryEntry } from '../db.js';
import { m } from '../platform/i18n.js';
import { outsideRecording } from '../platform/command.js';
import { printDiagram, type Diagram } from '../knowledge/diagram.shared.js';
import { mapIndexOf, type MapIndex } from './mapIndex.js';
import { areaDiagram, areasDiagram, DIAGRAM_KIND, flowDiagram, groupsDiagram, slugOf, type DiagramKind, type DiagramWords } from './mapDiagram.js';
import { MAP_NODE } from './mapShapes.shared.js';
import { areaTitle } from '../models/codeMap.shared.js';

const PAGE_PREFIX = 'map-';
const PART = '-';
const SHORT_HEAD = 7;
const TARGET_LETTER = 't';
const AUTHOR = 'dock';
const EMPTY_LAYOUT = '{}';

export const mapPageId = (projectId: string, kind: DiagramKind, target: string): string => `${PAGE_PREFIX}${kind}${PART}${slugOf(target || kind, TARGET_LETTER)}${PART}${projectId}`;

function wordsOf(projectName: string, head: string): DiagramWords {
  const words = m();
  return { area: { project: projectName, rootFiles: words.mapRootFiles }, note: words.mapDiagramNote(head.slice(0, SHORT_HEAD)), uses: words.mapDiagramUses, outside: words.mapDiagramOutside };
}

function drawn(index: MapIndex, kind: DiagramKind, target: string, words: DiagramWords): Diagram | null {
  if (kind === DIAGRAM_KIND.areas) return areasDiagram(index, words);
  if (kind === DIAGRAM_KIND.groups) return groupsDiagram(index, words);
  if (kind === DIAGRAM_KIND.area) return [...index.nodes.values()].some((node) => node.area === target) ? areaDiagram(index, target, words) : null;
  return index.nodes.get(target)?.kind === MAP_NODE.symbol ? flowDiagram(index, target, words) : null;
}

const titleOf = (kind: DiagramKind, target: string, index: MapIndex, words: DiagramWords): string => {
  if (kind === DIAGRAM_KIND.flow) return m().mapDiagramTitle(kind, index.nodes.get(target)?.name ?? target);
  return m().mapDiagramTitle(kind, areaTitle(target, words.area));
};

export interface DrawAsk { projectId: string; kind: DiagramKind; target: string }
export async function drawMapDiagram(ask: DrawAsk): Promise<MemoryEntry | null> {
  const project = getProject(ask.projectId);
  if (!project) return null;
  const index = await mapIndexOf(ask.projectId);
  const words = wordsOf(project.name, mapStateOf(ask.projectId)?.head ?? '');
  const diagram = drawn(index, ask.kind, ask.target, words);
  if (!diagram) return null;
  const id = mapPageId(ask.projectId, ask.kind, ask.target);
  const existing = getMemory(id);
  const page = { project_id: ask.projectId, kind: 'diagram' as const, title: titleOf(ask.kind, ask.target, index, words), body: printDiagram(diagram), author: AUTHOR, origin: 'dock' as const, accepted: true };
  const saved = existing ? outsideRecording(() => saveMemory({ ...page, id })) : saveMemory({ ...page, as: id });
  if (!existing) setPageData(saved.id, { layout: EMPTY_LAYOUT });
  return saved;
}

function targetsOf(index: MapIndex, kind: DiagramKind): string[] {
  if (kind === DIAGRAM_KIND.area) return [...new Set([...index.nodes.values()].map((node) => node.area))];
  if (kind === DIAGRAM_KIND.flow) return [...index.nodes.values()].filter((node) => node.kind === MAP_NODE.symbol).map((node) => node.id);
  return [''];
}

const KINDS = Object.values(DIAGRAM_KIND);
export async function redrawMapDiagrams(projectId: string): Promise<number> {
  const pages = listMemory(projectId).filter((page) => page.kind === 'diagram' && page.id.startsWith(PAGE_PREFIX) && page.id.endsWith(`${PART}${projectId}`));
  if (!pages.length) return 0;
  const index = await mapIndexOf(projectId);
  let redrawn = 0;
  for (const kind of KINDS) {
    const mine = pages.filter((page) => page.id.startsWith(`${PAGE_PREFIX}${kind}${PART}`));
    if (!mine.length) continue;
    const ids = new Set(mine.map((page) => page.id));
    for (const target of targetsOf(index, kind)) {
      if (!ids.has(mapPageId(projectId, kind, target))) continue;
      if (await drawMapDiagram({ projectId, kind, target })) redrawn += 1;
    }
  }
  return redrawn;
}

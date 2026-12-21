import { getProject, listProjects, mapStateOf, setMapState } from '../db.js';
import { outsideRecording } from '../platform/command.js';
import { announce, when } from '../platform/lifecycle.js';
import { announce as tell } from '../platform/bus.js';
import { baseCommit } from './baseTree.js';
import { buildMap } from './mapBuild.js';
import { redrawMapDiagrams } from './mapDiagramPages.js';
import { BASE_MOVE, MAP_STATUS, type BaseMove } from './mapShapes.shared.js';

const SETTLE_MS = 5_000;

interface Waiting { full: boolean; due: ReturnType<typeof setTimeout> }
const waiting = new Map<string, Waiting>();
const running = new Map<string, Promise<void>>();

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function pass(projectId: string, full: boolean): Promise<void> {
  const project = getProject(projectId);
  if (!project?.repo_path) return;
  tell({ type: 'map', project_id: projectId });
  let built = false;
  try {
    await buildMap(project, full);
    built = true;
  } catch (e) {
    setMapState(projectId, { status: MAP_STATUS.failed, stage: '', last_error: said(e) });
  }
  if (built) await redrawMapDiagrams(projectId).catch((e: unknown) => setMapState(projectId, { last_error: said(e) }));
  tell({ type: 'map', project_id: projectId });
}

export function runMapPass(projectId: string, full = false): Promise<void> {
  const before = running.get(projectId) ?? Promise.resolve();
  const next = before.then(() => outsideRecording(() => pass(projectId, full)));
  running.set(projectId, next);
  void next.finally(() => { if (running.get(projectId) === next) running.delete(projectId); });
  return next;
}

export function queueMapPass(projectId: string, full = false): void {
  const before = waiting.get(projectId);
  if (before) clearTimeout(before.due);
  const wantsFull = full || before?.full === true;
  waiting.set(projectId, { full: wantsFull, due: setTimeout(() => { waiting.delete(projectId); void runMapPass(projectId, wantsFull); }, SETTLE_MS) });
}

export async function mapReady(projectId: string): Promise<void> {
  const state = mapStateOf(projectId);
  if (!state?.built_at) { await runMapPass(projectId); return; }
  await running.get(projectId);
}

async function baseMovedFrom(projectId: string): Promise<boolean> {
  const project = getProject(projectId);
  if (!project?.repo_path) return false;
  const head = await baseCommit(project.repo_path, project.base_branch).catch(() => '');
  return head !== '' && head !== mapStateOf(projectId)?.head;
}

function onBaseMoved({ projectId, by }: { projectId: string; by: BaseMove }): void {
  if (by !== BASE_MOVE.external) { queueMapPass(projectId); return; }
  void baseMovedFrom(projectId).then((moved) => { if (moved) queueMapPass(projectId); });
}

export function startMapUpdates(): void {
  when('baseMoved', onBaseMoved);
  for (const project of listProjects()) announce('baseMoved', { projectId: project.id, by: BASE_MOVE.external });
}

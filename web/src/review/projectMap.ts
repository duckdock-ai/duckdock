import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../platform/api';
import { WHOLE, type AreaWords } from '../../../server/src/models/codeMap.shared';

export const MAP_CHANGED = 'duckdock-map';
const SEARCH_SETTLE_MS = 200;

export interface MapStamp { head: string; behind: number; freshness: string; state: string }
export interface MapStatus {
  stamp: MapStamp; state: string; head: string; behind: number; pass: string; took_ms: number; files: number; areas: number;
  unread: { file: string; reason: string }[]; unread_total: number; missing: string[]; building: { stage: string; done: number; of: number } | null; last_error: string;
}
export interface MapHit { id: string; kind: string; where: string; head: string; area: string; why: string; score: number }
export interface MapLink { id: string; edge: string; conf: string; where: string }
export interface Explained {
  found: boolean; node?: { id: string; kind: string; where: string; head: string; area: string }; inside?: string[];
  uses?: MapLink[]; uses_total?: number; used_by?: MapLink[]; used_by_total?: number; tests?: string[];
  changed?: { commit: string; subject: string; at: number } | null; read?: string;
}
export interface AreaCrossing { area: string; count: number; sample: string[] }
export interface AreaCard { id: string; files_total: number; units: number; tests: string[]; in: AreaCrossing[]; out: AreaCrossing[]; files: { path: string; units: number }[] }

export function useMapStatus(projectId: string): { status: MapStatus | null | undefined; rebuild: () => Promise<unknown> } {
  const [got, setGot] = useState<{ of: string; status: MapStatus | null } | null>(null);
  const asked = useRef(0);
  const reload = useCallback(() => {
    const turn = ++asked.current;
    const take = (status: MapStatus | null) => { if (asked.current === turn) setGot((was) => ({ of: projectId, status: status ?? (was?.of === projectId ? was.status : null) })); };
    api<MapStatus>(`/projects/${projectId}/map/status`).then(take, () => take(null));
  }, [projectId]);
  useEffect(() => {
    reload();
    window.addEventListener(MAP_CHANGED, reload);
    return () => window.removeEventListener(MAP_CHANGED, reload);
  }, [reload]);
  const rebuild = useCallback(() => api(`/projects/${projectId}/map/build`, 'POST', {}), [projectId]);
  return { status: got?.of === projectId ? got.status : undefined, rebuild };
}

export interface MapFound { hits: MapHit[]; more: number }
export function useMapSearch(projectId: string, query: string): MapFound | null {
  const [got, setGot] = useState<{ of: string; found: MapFound } | null>(null);
  const asked = query.trim();
  useEffect(() => {
    if (!asked) return undefined;
    let current = true;
    const due = setTimeout(() => {
      api<MapFound>(`/projects/${projectId}/map/search?q=${encodeURIComponent(asked)}`).then((found) => { if (current) setGot({ of: `${projectId} ${asked}`, found: { hits: found.hits, more: found.more } }); }).catch(() => { if (current) setGot({ of: `${projectId} ${asked}`, found: { hits: [], more: 0 } }); });
    }, SEARCH_SETTLE_MS);
    return () => { current = false; clearTimeout(due); };
  }, [projectId, asked]);
  if (!asked) return null;
  return got?.of === `${projectId} ${asked}` ? got.found : null;
}

export type Picked = { kind: 'node'; node: string } | { kind: 'area'; area: string };
export function usePickedCard(projectId: string, picked: Picked | null): Explained | AreaCard | null {
  const [got, setGot] = useState<{ of: string; card: Explained | AreaCard } | null>(null);
  const path = picked ? (picked.kind === 'node' ? `/projects/${projectId}/map/explain?node=${encodeURIComponent(picked.node)}` : `/projects/${projectId}/map/area?area=${encodeURIComponent(picked.area)}`) : '';
  useEffect(() => {
    if (!path) return undefined;
    let current = true;
    api<Explained | AreaCard>(path).then((card) => { if (current) setGot({ of: path, card }); }).catch(() => undefined);
    return () => { current = false; };
  }, [path]);
  return path && got?.of === path ? got.card : null;
}

export const isAreaCard = (card: Explained | AreaCard): card is AreaCard => 'files_total' in card;

export type { AreaWords } from '../../../server/src/models/codeMap.shared';
export { areaTitle } from '../../../server/src/models/codeMap.shared';
export const groupTitle = (group: string, words: AreaWords): string => (group === WHOLE ? words.project : group);
export const pileTitle = (name: string, words: AreaWords): string => (name === WHOLE ? words.rootFiles : name);

export const DIAGRAM = { areas: 'areas', area: 'area', flow: 'flow' } as const;
export type DiagramKind = (typeof DIAGRAM)[keyof typeof DIAGRAM];
export const drawDiagram = (projectId: string, kind: DiagramKind, target: string) => api<{ page_id: string; title: string }>(`/projects/${projectId}/map/diagram`, 'POST', { kind, target });

export interface MapDiffed { commits: number; files: number; ids: string[] }
export function useMapDiff(projectId: string): MapDiffed | null {
  const [got, setGot] = useState<{ of: string; diff: MapDiffed | null } | null>(null);
  useEffect(() => {
    let current = true;
    api<MapDiffed>(`/projects/${projectId}/map/diff`).then(
      (diff) => {
        if (!current) return;
        setGot({ of: projectId, diff: { commits: diff.commits, files: diff.files, ids: diff.ids } });
        api(`/projects/${projectId}/map/seen`, 'POST', {}).catch(() => undefined);
      },
      () => { if (current) setGot({ of: projectId, diff: null }); },
    );
    return () => { current = false; };
  }, [projectId]);
  return got?.of === projectId ? got.diff : null;
}

export interface PathHop { id: string; where: string; edge?: string }
export interface PathAnswer { found: boolean; hops?: PathHop[]; none?: { reach_from: number; reach_to: number; same_area: boolean; found_ignoring_direction?: number } }
export const askPath = (projectId: string, from: string, to: string, directed: boolean) =>
  api<PathAnswer>(`/projects/${projectId}/map/path?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&directed=${String(directed)}`);
export interface ImpactAnswer { targets: { id: string; where: string }[]; ids: string[]; touches: { files_total: number; units_total: number } }
export const askImpact = (projectId: string, target: string) => api<ImpactAnswer>(`/projects/${projectId}/map/impact?target=${encodeURIComponent(target)}`);

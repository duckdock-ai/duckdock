import { useCallback, useRef, useState } from 'react';
import { useT, type Dict } from '../platform/i18n';
import { areaTitle, askImpact, askPath, useMapDiff, type AreaWords, type MapDiffed } from './projectMap';

export const LENS = { changed: 'changed', impact: 'impact', path: 'path', pick: 'pick' } as const;
export type LensKind = (typeof LENS)[keyof typeof LENS];
export interface Lens { kind: LensKind; ids: string[]; anchors: string[]; note: string; from: string }
const AREA = 'area:';
const NAME_MARK = '#';
const FILE_MARK = ':';

export function titleOfDrawn(id: string, words: AreaWords): string {
  if (id.startsWith(AREA)) return areaTitle(id.slice(AREA.length), words);
  const name = id.includes(NAME_MARK) ? id.slice(id.lastIndexOf(NAME_MARK) + 1) : id.slice(id.indexOf(FILE_MARK) + 1);
  return name || id;
}
const placeOf = (id: string) => (id.startsWith(AREA) ? id.slice(AREA.length) : id);

export const hereOf = (kind: LensKind | null, t: Dict): ((count: number) => string) => {
  if (kind === LENS.changed) return t.review.mapChangedHere;
  if (kind === LENS.impact) return t.review.mapImpactHere;
  if (kind === LENS.path) return t.review.mapOnPath;
  return t.review.mapFoundHere;
};

async function pathLens(projectId: string, from: string, to: string, t: Dict, words: AreaWords): Promise<Lens> {
  const names = [titleOfDrawn(from, words), titleOfDrawn(to, words)] as const;
  const direct = await askPath(projectId, from, to, true);
  if (direct.found && direct.hops) return { kind: LENS.path, ids: direct.hops.map((hop) => hop.id), anchors: [], note: t.review.mapPathFound(...names, direct.hops.length - 1), from };
  if (direct.none?.found_ignoring_direction === undefined) return { kind: LENS.path, ids: [], anchors: [from, to], note: t.review.mapPathNone(...names), from };
  const loose = await askPath(projectId, from, to, false);
  return { kind: LENS.path, ids: loose.hops?.map((hop) => hop.id) ?? [], anchors: [from, to], note: t.review.mapPathEitherWay(...names, (loose.hops?.length ?? 1) - 1), from };
}

export interface LensActs { lens: Lens | null; diff: MapDiffed | null; changed: () => void; impact: (id: string) => void; pathFrom: (id: string) => void; pathTo: (id: string) => void; clear: () => void }
export function useLens(projectId: string, words: AreaWords): LensActs {
  const t = useT();
  const diff = useMapDiff(projectId);
  const [lens, setLens] = useState<Lens | null>(null);
  const asked = useRef(0);
  const settle = useCallback((work: Promise<Lens>) => {
    const turn = ++asked.current;
    work.then((next) => { if (asked.current === turn) setLens(next); }).catch(() => undefined);
  }, []);
  const changed = useCallback(() => {
    asked.current += 1;
    setLens((was) => (was?.kind === LENS.changed || !diff?.ids.length ? null : { kind: LENS.changed, ids: diff.ids, anchors: [], note: t.review.mapChangedNote(diff.commits, diff.files), from: '' }));
  }, [diff, t]);
  const impact = useCallback((id: string) => settle(askImpact(projectId, placeOf(id)).then((found) => {
    const name = titleOfDrawn(id, words);
    const note = found.ids.length ? t.review.mapImpactNote(name, found.touches.units_total, found.touches.files_total) : t.review.mapImpactNone(name);
    return { kind: LENS.impact, ids: found.ids, anchors: found.targets.map((target) => target.id), note, from: id };
  })), [projectId, settle, t, words]);
  const pathFrom = useCallback((id: string) => { asked.current += 1; setLens({ kind: LENS.pick, ids: [], anchors: [id], note: t.review.mapPathPick(titleOfDrawn(id, words)), from: id }); }, [t, words]);
  const pathTo = useCallback((id: string) => {
    if (!lens || lens.kind !== LENS.pick || id === lens.from) return;
    if (id.startsWith(AREA)) { setLens({ ...lens, note: t.review.mapPathNeedsNode(titleOfDrawn(lens.from, words)) }); return; }
    settle(pathLens(projectId, lens.from, id, t, words));
  }, [lens, projectId, settle, t, words]);
  const clear = useCallback(() => { asked.current += 1; setLens(null); }, []);
  return { lens, diff, changed, impact, pathFrom, pathTo, clear };
}

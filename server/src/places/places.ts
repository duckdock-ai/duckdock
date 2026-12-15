import { getPlace, type Agent, type PlaceRow, type Project, type Stage, type Task } from '../db.js';
import { m } from '../platform/i18n.js';
import { SANDBOXED_NEEDS, type RuntimeNeed } from '../agents/adapters/types.js';
import { LOCAL_PLACE, localPlace } from './local.js';
import { dockerPlace } from './docker.js';
import type { Opened, PlaceKind, PlaceRef } from './place.js';

const kinds = new Map<string, PlaceKind>([[localPlace.id, localPlace], [dockerPlace.id, dockerPlace]]);
export const placeKindOf = (kind: string): PlaceKind | undefined => kinds.get(kind);

const thisMachine = (): PlaceRef => ({ id: LOCAL_PLACE, name: m().thisMachine, kind: LOCAL_PLACE, settings: '{}' });
const refOf = (place: PlaceRow): PlaceRef => ({ id: place.id, name: place.name, kind: place.kind, settings: place.settings });

export class PlaceMissing extends Error {}
function placeNamed(id: string): PlaceRef {
  if (id === LOCAL_PLACE) return thisMachine();
  const place = getPlace(id);
  if (!place) throw new PlaceMissing(m().placeMissing(id));
  return refOf(place);
}

type Chosen = Pick<Task, 'place_id' | 'placed_on'>;
export function placeFor(task: Chosen, stage: Pick<Stage, 'place'> | null, agent: Pick<Agent, 'place_id'> | null, project: Pick<Project, 'place_id'>): PlaceRef {
  const id = task.placed_on ?? task.place_id ?? stage?.place ?? agent?.place_id ?? project.place_id ?? LOCAL_PLACE;
  return placeNamed(id);
}

function kindFor(place: PlaceRef): PlaceKind {
  const kind = placeKindOf(place.kind);
  if (!kind) throw new PlaceMissing(m().placeKindUnknown(place.name, place.kind));
  return kind;
}

export function placeRefusal(place: PlaceRef, needs: RuntimeNeed[]): string | null {
  const kind = kindFor(place);
  const unmet = needs.filter((need) => !kind.meets(need));
  return unmet.length ? m().placeCannot(place.name, unmet.map((need) => m().runtimeNeed[need])) : null;
}

export const openPlace = (place: PlaceRef): Promise<Opened> => kindFor(place).open(place);

export const openPlaceFor = (task: Chosen, stage: Pick<Stage, 'place'> | null, agent: Pick<Agent, 'place_id'> | null, project: Pick<Project, 'place_id'>): Promise<Opened> => openPlace(placeFor(task, stage, agent, project));

export const isLocal = (place: PlaceRef): boolean => place.kind === LOCAL_PLACE;
export const runtimeNeeds = (place: PlaceRef, needs: RuntimeNeed[]): RuntimeNeed[] => (kindFor(place).confines ? needs.filter((need) => !SANDBOXED_NEEDS.has(need)) : needs);

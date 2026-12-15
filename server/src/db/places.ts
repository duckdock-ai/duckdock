import { asc, eq } from 'drizzle-orm';
import { orm } from './connection.js';
import { places, type PlaceRow } from './schema/index.js';

export type { PlaceRow } from './schema/index.js';
export const listPlaces = (): PlaceRow[] => orm.select().from(places).orderBy(asc(places.created)).all();
export const getPlace = (id: string): PlaceRow | undefined => orm.select().from(places).where(eq(places.id, id)).get();

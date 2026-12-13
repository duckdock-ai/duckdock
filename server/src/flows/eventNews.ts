import type { EventRow } from '../services/services.shared.js';
import { valueAt } from '../platform/heldValue.js';
import { EVENT_VALUE } from '../shapes/stepValues.shared.js';

const MAX_SEEN = 500;
const MAX_PER_POLL = 10;
const EVENT_PLACE = new RegExp(`\\{\\{${EVENT_VALUE}\\.([\\w.-]+)\\}\\}`, 'g');

export const withEvent = (text: string, row: Record<string, unknown> | null): string => text.replace(EVENT_PLACE, (_, path: string) => (row ? valueAt(row, path) : ''));

export interface Polled { fresh: EventRow[]; seen: string[] }
export function freshAmong(rows: EventRow[], seen: string[] | null): Polled {
  if (seen === null) return { fresh: [], seen: rows.map((one) => one.key).slice(0, MAX_SEEN) };
  const fresh = rows.filter((one) => !seen.includes(one.key)).reverse().slice(0, MAX_PER_POLL);
  return { fresh, seen: [...fresh.map((one) => one.key), ...seen].slice(0, MAX_SEEN) };
}


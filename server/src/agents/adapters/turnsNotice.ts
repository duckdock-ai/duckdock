import { m } from '../../platform/i18n.js';
import { MINUTE_MS } from '../../platform/units.js';
import type { Clock } from './types.js';

const NOTICE_SHARE = 0.9;
export const ELAPSED_NOTE_EVERY_MS = 600_000;

export const noticeTurn = (max: number): number => Math.min(Math.ceil(max * NOTICE_SHARE), max - 1);

export const noticeDue = (used: number, max: number, noticed: boolean): boolean => !noticed && max > 1 && used >= noticeTurn(max);

export function elapsedNotes(clock: Clock | undefined, now: () => number = Date.now): () => string {
  let shown = clock?.started ?? 0;
  return () => {
    if (!clock) return '';
    const at = now();
    if (at - shown < ELAPSED_NOTE_EVERY_MS) return '';
    shown = at;
    return m().elapsedNotice(Math.floor((at - clock.started) / MINUTE_MS), Math.round(clock.limitMs / MINUTE_MS));
  };
}

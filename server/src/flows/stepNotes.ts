import { z } from 'zod';
import { listEvents, setEventDetail } from '../db.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';

export const NOTE = 'note';
const noteDetail = z.object({ to: z.string(), delivered: z.boolean().default(false) });
export const noteTo = (to: string) => JSON.stringify({ to, delivered: false });

export function takeNotes(taskId: string, names: string[]): string {
  const wanted = new Set(names.map((name) => name.trim().toLowerCase()).filter(Boolean));
  const mine = listEvents(taskId).filter((e) => e.kind === NOTE).flatMap((e) => {
    const detail = readJson(e.detail, noteDetail);
    return detail && !detail.delivered && wanted.has(detail.to.toLowerCase()) ? [{ e, detail }] : [];
  });
  for (const { e, detail } of mine) setEventDetail(e.id, JSON.stringify({ ...detail, delivered: true }));
  return mine.length ? m().notesBrief(mine.map(({ e }) => `- ${e.actor}: ${e.text}`).join('\n')) : '';
}

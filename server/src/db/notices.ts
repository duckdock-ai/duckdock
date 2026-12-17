import { redacted } from '../platform/redact.js';
import { and, desc, eq, gte, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { listOf, readJson } from '../platform/stored.js';
import { orm } from './connection.js';
import './core.js';
import { notices, type NoticeRow } from './schema/index.js';

import type { Notice } from '../shapes/notice.shared.js';
export type { Notice };
const peopleOf = (raw: string): string[] => readJson(raw, listOf(z.string()), []);
const toNotice = (r: NoticeRow): Notice => ({ ...r, people: peopleOf(r.people) });
export const getNotice = (id: number): Notice | undefined => { const r = orm.select().from(notices).where(eq(notices.id, id)).get(); return r && toNotice(r); };
export function addNotice(n: Pick<Notice, 'project_id' | 'task_id' | 'subject' | 'kind' | 'title' | 'text' | 'people'>) {
  return toNotice(orm.insert(notices).values({ ...n, title: redacted(n.title), text: redacted(n.text), created: Date.now(), people: JSON.stringify(n.people) }).returning().get());
}
export const closeSubject = (subject: string): Notice[] => orm.update(notices).set({ closed: Date.now() }).where(and(eq(notices.subject, subject), isNull(notices.closed))).returning().all().map(toNotice);
export const hasOpenSubject = (subject: string): boolean => orm.select({ id: notices.id }).from(notices).where(and(eq(notices.subject, subject), isNull(notices.closed))).limit(1).get() !== undefined;
export const raisedSince = (projectId: string, kind: string, since: number): Notice[] => orm.select().from(notices).where(and(eq(notices.project_id, projectId), eq(notices.kind, kind), gte(notices.created, since))).all().map(toNotice);
export function closeNotices(taskId: string, keepKind: string | null): Notice[] {
  const kindLeft = keepKind === null ? undefined : or(ne(notices.kind, keepKind), isNull(notices.kind));
  return orm.update(notices).set({ closed: Date.now() }).where(and(eq(notices.task_id, taskId), isNull(notices.closed), kindLeft)).returning().all().map(toNotice);
}
export const openNoticesOf = (projectId: string): Notice[] => orm.select().from(notices).where(and(eq(notices.project_id, projectId), isNull(notices.closed))).orderBy(desc(notices.id)).all().map(toNotice);
export const listNotices = (limit: number): Notice[] => orm.select().from(notices).orderBy(sql`${notices.closed} IS NOT NULL`, desc(notices.id)).limit(limit).all().map(toNotice);
export function readNotices(ids: number[] | null, projectId: string | null) {
  const now = Date.now();
  const which = ids ? inArray(notices.id, ids) : projectId ? eq(notices.project_id, projectId) : undefined;
  orm.update(notices).set({ read: now }).where(and(isNull(notices.read), which)).run();
}
export const unreadNotice = (id: number): Notice | undefined => { const r = orm.update(notices).set({ read: null }).where(eq(notices.id, id)).returning().get(); return r && toNotice(r); };
export const deleteNoticesOf = (taskId: string) => { orm.delete(notices).where(eq(notices.task_id, taskId)).run(); };

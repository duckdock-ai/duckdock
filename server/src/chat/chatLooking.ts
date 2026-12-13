import { PANEL_VIEWS } from '../platform/screens.shared.js';
import { z } from 'zod';
import { getMemory, getTask, listAgents, listPipelines } from '../db.js';
import { m } from '../platform/i18n.js';

const MAX_REF_ID_CHARS = 300;
const REF_KINDS = ['task', 'agent', 'flow', 'page', 'file', 'code'] as const;
export const ref = z.object({ kind: z.enum(REF_KINDS), id: z.string().max(MAX_REF_ID_CHARS) });
type Ref = z.infer<typeof ref>;
const MAX_ABOUT = 8;
export const looking = z.object({ view: z.enum(PANEL_VIEWS).nullable().catch(null), open: ref.nullable().default(null), about: z.array(ref).max(MAX_ABOUT).default([]) });
export type Looking = z.infer<typeof looking>;

const PLAIN_PATH = /^[^\n"]+$/;
const AT_LINES = /:\d+(-\d+)?$/;
function codeNamed(id: string, projectId: string): string {
  const cut = id.indexOf(':');
  const hash = id.lastIndexOf('#');
  if (cut === 0 && !PLAIN_PATH.test(id)) return '';
  if (cut === 0) return AT_LINES.test(id) && !id.includes('..') ? m().codeLines(id.slice(1)) : m().codePlace(id.slice(1));
  const task = getTask(id.slice(0, Math.max(cut, 0)));
  if (cut < 0 || hash < cut || task?.project_id !== projectId || !PLAIN_PATH.test(id)) return '';
  return m().codeRef(id.slice(hash + 1), id.slice(cut + 1, hash), task.title, task.id);
}
export function named(r: Ref, projectId: string): string {
  if (r.kind === 'code') return codeNamed(r.id, projectId);
  if (r.kind === 'file') return PLAIN_PATH.test(r.id) && !r.id.includes('..') ? `${m().refKinds.file} ${r.id}` : '';
  const title = { task: () => { const t = getTask(r.id); return t?.project_id === projectId ? t.title : undefined; }, agent: () => listAgents().find((a) => a.id === r.id)?.name, flow: () => listPipelines().find((p) => p.id === r.id)?.name, page: () => { const e = getMemory(r.id); return e?.project_id === projectId ? e.title : undefined; } }[r.kind]();
  return title ? `${m().refKinds[r.kind]} "${title}" (${r.id})` : '';
}
export function contextLines(l: Looking | undefined, projectId: string): string[] {
  if (!l) return [];
  const about = l.about.map((r) => named(r, projectId)).filter(Boolean);
  const open = l.open && !l.about.some((r) => r.kind === l.open?.kind && r.id === l.open.id) ? named(l.open, projectId) : '';
  return [about.length ? m().chatAbout(about.join('; ')) : '', l.view ? m().chatLooking(l.view, open) : ''].filter(Boolean);
}

import { z } from 'zod';
import { exportProject, type ProjectArchive } from '../admin/transfer.js';
import type { EvalCase } from '../db.js';

const ARCHIVED_PARTS = new Set(['knowledge', 'pipelines'] as const);
const pageShape = z.object({ id: z.string(), created: z.number(), updated: z.number(), task_id: z.string().nullable().default(null) }).loose();
const versionShape = z.object({ memory_id: z.string(), version: z.number(), title: z.string(), body: z.string(), ts: z.number(), task_id: z.string().nullable().default(null) }).loose();
type Row = Record<string, unknown>;

function pageAsOf(raw: Row, versions: z.infer<typeof versionShape>[], since: number, taskId: string | null): Row | null {
  const page = pageShape.safeParse(raw);
  if (!page.success || page.data.created > since || (taskId && page.data.task_id === taskId)) return null;
  if (page.data.updated <= since) return raw;
  const earlier = versions.filter((one) => one.memory_id === page.data.id && one.ts <= since && one.task_id !== taskId).sort((a, b) => b.version - a.version)[0];
  return earlier ? { ...raw, title: earlier.title, body: earlier.body, version: earlier.version, updated: earlier.ts } : null;
}

export function archiveAsOf(archive: ProjectArchive, since: number, taskId: string | null): ProjectArchive {
  const versions = archive.memory_versions.flatMap((raw) => { const read = versionShape.safeParse(raw); return read.success ? [read.data] : []; });
  const memory = archive.memory.flatMap((raw): Row[] => { const page = pageAsOf(raw, versions, since, taskId); return page ? [page] : []; });
  const kept = new Set(memory.map((page) => String(page.id)));
  const memory_versions = archive.memory_versions.filter((raw) => { const read = versionShape.safeParse(raw); return read.success && kept.has(read.data.memory_id) && read.data.ts <= since; });
  return { ...archive, memory, memory_versions, tasks: [], events: [], runs: [], chat: [], conversations: [] };
}

export const caseArchive = async (row: Pick<EvalCase, 'project_id' | 'pipeline_id' | 'started_at' | 'task_id'>): Promise<ProjectArchive> =>
  archiveAsOf(await exportProject(row.project_id, ARCHIVED_PARTS, { pipelineId: row.pipeline_id }), row.started_at, row.task_id);

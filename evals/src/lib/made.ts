import { Database } from 'bun:sqlite';
import { join } from 'node:path';
import { z } from 'zod';
import type { Made, MadeTask } from './grade.js';

const DELIVERY_KINDS = ['merge', 'push', 'pull'];
const WRITING_KIND = 'work';
const READ_LIMIT = 'read';

const taskRow = z.object({ id: z.string(), project: z.string(), title: z.string(), description: z.string(), kind: z.string(), parent_id: z.string().nullable(), needs: z.string(), agent_id: z.string().nullable(), pipeline_id: z.string().nullable(), follow_up: z.string(), pages: z.string(), created: z.number() });
const agentRow = z.object({ id: z.string(), name: z.string(), read_only: z.number() });
const pipelineRow = z.object({ id: z.string(), name: z.string(), stages: z.string() });
const stageShape = z.array(z.object({ kind: z.string(), agent_id: z.string().default(''), limits: z.object({ files: z.string().optional() }).optional() }));
const routeDetail = z.object({ route: z.object({ changes_files: z.boolean().optional() }) });
const eventRow = z.object({ task_id: z.string(), detail: z.string() });
const chatRow = z.object({ text: z.string() });
const ids = z.array(z.string());
const triggerRow = z.object({ pipeline_id: z.string().nullable(), agent_id: z.string().nullable().optional() });
const projectRow = z.object({ pipeline_id: z.string().nullable() });

type Agent = z.infer<typeof agentRow>;
type Pipeline = z.infer<typeof pipelineRow>;

function pipelineRoute(pipeline: Pipeline, agents: Agent[]) {
  const stages = stageShape.parse(JSON.parse(pipeline.stages));
  const reads = (agentId: string) => agents.find((a) => a.id === agentId)?.read_only === 1;
  const writes = stages.some((s) => s.kind === WRITING_KIND && s.limits?.files !== READ_LIMIT && !reads(s.agent_id));
  return { writes, delivers: stages.some((s) => DELIVERY_KINDS.includes(s.kind)), route: pipeline.name };
}

function routeOf(task: { pipeline_id: string | null; agent_id?: string | null | undefined }, agents: Agent[], pipelines: Pipeline[]) {
  const pipeline = pipelines.find((p) => p.id === task.pipeline_id);
  if (pipeline) return pipelineRoute(pipeline, agents);
  const agent = agents.find((a) => a.id === task.agent_id);
  const writes = agent ? agent.read_only !== 1 : false;
  return { writes, delivers: writes, route: agent?.name ?? '' };
}

function changesFilesOf(details: string[]): boolean | null {
  for (const detail of details) {
    try {
      const read = routeDetail.safeParse(JSON.parse(detail));
      if (read.success && read.data.route.changes_files !== undefined) return read.data.route.changes_files;
    } catch { continue; }
  }
  return null;
}

export function madeIn(home: string, projectId: string, since: number, seen: { started: Set<string>; before: Set<string> }): Made {
  const db = new Database(join(home, 'duckdock.db'), { readonly: true });
  try {
    const all = <T>(shape: z.ZodType<T>, sql: string, ...params: (string | number)[]) => z.array(shape).parse(db.query(sql).all(...params));
    const tasks = all(taskRow, 'SELECT t.id, p.name AS project, t.title, t.description, t.kind, t.parent_id, t.needs, t.agent_id, t.pipeline_id, t.follow_up, t.pages, t.created FROM tasks t JOIN projects p ON p.id = t.project_id ORDER BY t.created');
    const agents = all(agentRow, 'SELECT id, name, read_only FROM agents');
    const pipelines = all(pipelineRow, 'SELECT id, name, stages FROM pipelines');
    const events = all(eventRow, "SELECT task_id, detail FROM events WHERE kind = 'system'");
    const made: MadeTask[] = tasks.filter((t) => !seen.before.has(t.id)).map((t) => ({
      id: t.id, project: t.project, title: t.title, description: t.description, kind: t.kind, parent: t.parent_id, needs: ids.parse(JSON.parse(t.needs)),
      ...routeOf(t, agents, pipelines),
      started: seen.started.has(t.id), followUp: t.follow_up.trim() !== '', pages: ids.parse(JSON.parse(t.pages)).length,
      changesFiles: changesFilesOf(events.filter((e) => e.task_id === t.id).map((e) => e.detail)),
    }));
    const calls = all(chatRow, "SELECT text FROM chat WHERE project_id = ? AND role = 'tool' AND ts >= ? ORDER BY id", projectId, since).map((row) => row.text);
    const fallback = all(projectRow, 'SELECT pipeline_id FROM projects WHERE id = ?', projectId)[0]?.pipeline_id ?? null;
    const schedules = all(triggerRow, 'SELECT * FROM triggers WHERE project_id = ?', projectId).map((t) => routeOf(t.pipeline_id || t.agent_id ? t : { pipeline_id: fallback }, agents, pipelines));
    return { schedules, tasks: made, calls, held: tasks.filter((t) => seen.before.has(t.id)).map((t) => ({ id: t.id, title: t.title, kind: t.kind })) };
  } finally { db.close(); }
}

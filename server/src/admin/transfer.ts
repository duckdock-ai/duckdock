import { z } from 'zod';
import { pipelinePublish } from '../flows/pipelineCommands.js';
import { announce } from '../platform/bus.js';
import { CommandError, run, type Actor } from '../platform/command.js';
import { MAX_LOOPS } from '../shapes/pipeline.shared.js';
import {
  createAgent, createPipeline, createProject, getProject, listAgents, listPipelines, newId, readRows, storedEdges, storedLayout, storedStages, transaction, transferRows, updateProject, writeRows,
  type Agent, type Pipeline, type Project, type Stage,
} from '../db.js';
import { git } from '../platform/git.js';
import { present } from '../platform/present.shared.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';

export interface ProjectArchive {
  format: 'duckdock-project';
  version: 1;
  exported: number;
  project: { id: string; name: string; base_branch: string; slots: number; check_command: string; prepare_command?: string; pipeline_id: string | null; remote: string; base_commit: string };
  pipelines: Pipeline[];
  agents: Omit<Agent, 'connection_id' | 'place_id'>[];
  memory: Row[]; memory_versions: Row[]; tasks: Row[]; events: Row[]; runs: Row[]; chat: Row[]; conversations?: Row[];
}
type Row = Record<string, unknown>;

const archivedPipeline = z.object({ id: z.string(), name: z.string().trim().min(1), stages: storedStages, edges: storedEdges, layout: storedLayout, max_loops: z.number().int().min(0).max(MAX_LOOPS) });
const archivedAgent = z.object({ id: z.string(), name: z.string().trim().min(1), prompt: z.string(), model: z.string(), runtime: z.string(), browser: z.number().int() }).loose();
const archiveShape = z.object({
  format: z.literal('duckdock-project'),
  version: z.literal(1),
  exported: z.number(),
  project: z.object({ id: z.string(), name: z.string().trim().min(1), base_branch: z.string(), slots: z.number().int().min(1), check_command: z.string(), prepare_command: z.string().optional(), pipeline_id: z.string().nullable(), remote: z.string(), base_commit: z.string() }),
  pipelines: z.array(archivedPipeline),
  agents: z.array(archivedAgent),
  memory: z.array(transferRows.memory), memory_versions: z.array(transferRows.memory_versions),
  tasks: z.array(transferRows.tasks), events: z.array(transferRows.events.loose()), runs: z.array(transferRows.runs), chat: z.array(transferRows.chat.loose()),
  conversations: z.array(transferRows.conversations).default([]),
});
type Archive = z.infer<typeof archiveShape>;
type ArchivedTask = Archive['tasks'][number];

export const PARTS = ['knowledge', 'tasks', 'pipelines', 'chat'] as const;
export type Part = (typeof PARTS)[number];
export const parseParts = (raw: unknown): Set<Part> => {
  const asked = (Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : PARTS).map(String);
  return new Set(PARTS.filter((p) => asked.includes(p)));
};

const quiet = (p: Promise<string>) => p.then((s) => s.trim()).catch(() => '');
const withoutLogin = (url: string) => url.replace(/^(\w+:\/\/)[^@/]+@/, '$1');

export interface Focus { pipelineId: string | null }
export async function exportProject(projectId: string, parts: Set<Part>, focus?: Focus): Promise<ProjectArchive> {
  const project = getProject(projectId);
  if (!project) throw new Error('project not found');
  const tasks = parts.has('tasks') ? readRows('tasks', 'project_id', [project.id]) : [];
  const taskIds = tasks.map((t) => String(t.id));
  const pipelineIds = new Set(focus ? [focus.pipelineId ?? ''] : [project.pipeline_id, ...tasks.map((t) => t.pipeline_id as string | null)].filter(Boolean) as string[]);
  const pipelines = parts.has('pipelines') ? listPipelines().filter((p) => pipelineIds.has(p.id)) : [];
  const agentIds = new Set((parts.has('pipelines') ? [...pipelines.flatMap((p) => p.stages.map((s) => s.agent_id)), ...tasks.map((t) => t.agent_id as string | null)] : []).filter(Boolean) as string[]);
  const memory = parts.has('knowledge') ? readRows('memory', 'project_id', [project.id]) : [];
  return {
    format: 'duckdock-project', version: 1, exported: Date.now(),
    project: {
      id: project.id, name: project.name, base_branch: project.base_branch, slots: project.slots, check_command: project.check_command, prepare_command: project.prepare_command, pipeline_id: focus ? focus.pipelineId : project.pipeline_id,
      remote: withoutLogin(await quiet(git(project.repo_path, 'config', '--get', 'remote.origin.url'))),
      base_commit: await quiet(git(project.repo_path, 'rev-parse', project.base_branch)),
    },
    pipelines,
    agents: listAgents().filter((a) => agentIds.has(a.id)).map(({ connection_id: _account, place_id: _place, ...a }) => a),
    memory,
    memory_versions: readRows('memory_versions', 'memory_id', memory.map((e) => String(e.id))),
    tasks: tasks.map((t) => ({ ...t, worktree: null, place_id: null, placed_on: null, session_id: null, sessions: '{}', run_started: null, heartbeat: null, activity: '' })),
    events: readRows('events', 'task_id', taskIds),
    runs: readRows('runs', 'task_id', taskIds).map((r) => ({ ...r, connection_id: null })),
    conversations: parts.has('chat') ? readRows('conversations', 'project_id', [project.id]).map((c) => ({ ...c, session_id: null })) : [],
    chat: parts.has('chat') ? readRows('chat', 'project_id', [project.id]).map((c) => ({ ...c, images: '[]' })) : [],
  };
}

function importAgents(agents: Archive['agents'], existing: Agent[]): { agentMap: Map<string, string>; made: number; reused: number } {
  const agentMap = new Map<string, string>();
  let made = 0, reused = 0;
  for (const ag of agents) {
    const twin = existing.find((e) => e.name === ag.name && e.prompt === ag.prompt && e.model === ag.model && e.runtime === ag.runtime);
    if (twin) { agentMap.set(ag.id, twin.id); reused += 1; continue; }
    const { id: _old, created: _when, ...fields } = ag;
    agentMap.set(ag.id, createAgent({ ...fields, browser: ag.browser ? 1 : 0 }).id);
    made += 1;
  }
  return { agentMap, made, reused };
}

export interface Unpublished { name: string; why: string }
function published(id: string, name: string, actor: Actor): Unpublished[] {
  try { run(pipelinePublish, { id }, actor); return []; }
  catch (e) { if (e instanceof CommandError) return [{ name, why: e.message }]; throw e; }
}

function importPipelines(pipelines: Archive['pipelines'], agentMap: Map<string, string>, actor: Actor): { pipeMap: Map<string, string>; unpublished: Unpublished[] } {
  const names = new Set(listPipelines().map((p) => p.name));
  const pipeMap = new Map<string, string>();
  const mapped = (s: Stage): Stage => ({ ...s, agent_id: agentMap.get(s.agent_id) ?? s.agent_id, ...(s.members ? { members: s.members.map(mapped) } : {}) });
  for (const p of pipelines) {
    let title = p.name;
    for (let n = 2; names.has(title); n++) title = `${p.name} (${n})`;
    names.add(title);
    pipeMap.set(p.id, createPipeline({ name: title, stages: p.stages.map(mapped), edges: p.edges, layout: p.layout, max_loops: p.max_loops }).id);
  }
  const made = listPipelines().filter((p) => [...pipeMap.values()].includes(p.id));
  return { pipeMap, unpublished: made.flatMap((p) => published(p.id, p.name, actor)) };
}

function landing(t: ArchivedTask, branches: Set<string>): { branch: string | null; keep: boolean } {
  const branch = t.branch && branches.has(String(t.branch)) ? t.branch : null;
  const midway = t.status !== 'done' && t.status !== 'backlog';
  return { branch, keep: !midway || (branch !== null && t.status === 'review') };
}

export interface ImportReport { project: Project; pages: number; tasks: number; parked: number; agents_made: number; agents_reused: number; pipelines: number; pipelines_unpublished: Unpublished[]; same_repository: boolean | null }

export interface ImportPlace { repoPath: string; baseBranch: string; name?: string | undefined; parts: Set<Part>; actor: Actor }

function archiveOf(raw: unknown): Archive {
  const read = archiveShape.safeParse(raw);
  if (read.success) return read.data;
  const first = read.error.issues[0];
  throw new Error(m().notAnArchive(first ? `${first.path.join('.')}: ${first.message}` : ''));
}

function taskRow(t: ArchivedTask, maps: { tasks: Map<string, string>; pipes: Map<string, string>; agents: Map<string, string> }, projectId: string, branches: Set<string>): { row: Row; parked: boolean } {
  const { branch, keep } = landing(t, branches);
  const ref = (map: Map<string, string>, id: string | null | undefined) => (id ? map.get(id) ?? null : null);
  const needs = readJson(t.needs ?? '[]', z.array(z.string()), []).flatMap((id) => maps.tasks.get(id) ?? []);
  return {
    parked: !keep,
    row: {
      ...t, id: maps.tasks.get(t.id), project_id: projectId, branch,
      status: keep ? t.status : 'backlog', stage_id: keep ? t.stage_id : null,
      pipeline_id: ref(maps.pipes, t.pipeline_id), agent_id: ref(maps.agents, t.agent_id), worktree: null, session_id: null, sessions: '{}',
      parent_id: ref(maps.tasks, t.parent_id), release_id: ref(maps.tasks, t.release_id), called_by: ref(maps.tasks, t.called_by), needs: JSON.stringify(needs), run_id: null, run_token: '',
    },
  };
}

export async function importProject(raw: unknown, place: ImportPlace): Promise<ImportReport> {
  const { repoPath, baseBranch, name, parts, actor } = place;
  const full = archiveOf(raw);
  const a: Archive = {
    ...full,
    ...(parts.has('knowledge') ? {} : { memory: [], memory_versions: [] }),
    ...(parts.has('tasks') ? {} : { tasks: [], events: [], runs: [] }),
    ...(parts.has('pipelines') ? {} : { pipelines: [], agents: [] }),
    ...(parts.has('chat') ? {} : { chat: [], conversations: [] }),
  };
  const branches = new Set((await quiet(git(repoPath, 'for-each-ref', '--format=%(refname:short)', 'refs/heads'))).split('\n').filter(Boolean));
  const same = a.project.base_commit ? (await quiet(git(repoPath, 'cat-file', '-t', a.project.base_commit))) === 'commit' : null;

  const existing = listAgents();
  let report: ImportReport | undefined;
  transaction(() => {
    const { agentMap, made, reused } = importAgents(a.agents ?? [], existing);
    const { pipeMap, unpublished } = importPipelines(a.pipelines, agentMap, actor);
    const project = createProject({ name: name?.trim() || a.project.name, repo_path: repoPath, base_branch: baseBranch, slots: Number(a.project.slots) || 2 });
    updateProject(project.id, { check_command: String(a.project.check_command ?? ''), prepare_command: String(a.project.prepare_command ?? ''), pipeline_id: a.project.pipeline_id ? pipeMap.get(a.project.pipeline_id) ?? null : null });

    const taskMap = new Map(a.tasks.map((t) => [String(t.id), newId()]));
    const pageMap = new Map(a.memory.map((e) => [String(e.id), newId()]));
    const runMap = new Map((a.runs ?? []).map((r) => [String(r.id), newId()]));
    const relink = (text: unknown) => String(text ?? '').replace(/\/p\/[\w-]+\/memory\?page=([\w-]+)/g, (whole, id: string) => (pageMap.has(id) ? `/p/${project.id}/memory?page=${pageMap.get(id)}` : whole));
    const ref = <K>(map: Map<string, K>, id: unknown) => (id ? map.get(String(id)) ?? null : null);

    const landed = a.tasks.map((t) => taskRow(t, { tasks: taskMap, pipes: pipeMap, agents: agentMap }, project.id, branches));
    const parked = landed.filter((one) => one.parked).length;
    writeRows('tasks', landed.map((one) => one.row));
    writeRows('runs', (a.runs ?? []).filter((r) => taskMap.has(String(r.task_id))).map((r) => ({ ...r, id: runMap.get(String(r.id)), task_id: taskMap.get(String(r.task_id)), connection_id: null })));
    writeRows('events', (a.events ?? []).filter((e) => taskMap.has(String(e.task_id))).map(({ id: _auto, ...e }) => ({ ...e, task_id: taskMap.get(String(e.task_id)), run_id: ref(runMap, e.run_id) })));
    writeRows('memory', a.memory.map((e) => ({ ...e, id: pageMap.get(String(e.id)), project_id: project.id, parent_id: ref(pageMap, e.parent_id), task_id: ref(taskMap, e.task_id), body: relink(e.body) })));
    writeRows('memory_versions', (a.memory_versions ?? []).filter((v) => pageMap.has(String(v.memory_id))).map((v) => ({ ...v, memory_id: pageMap.get(String(v.memory_id)), task_id: ref(taskMap, v.task_id), body: relink(v.body) })));
    const talkMap = new Map((a.conversations ?? []).map((c) => [String(c.id), newId()]));
    writeRows('conversations', (a.conversations ?? []).map((c) => ({ ...c, id: talkMap.get(String(c.id)), project_id: project.id, session_id: null })));
    writeRows('chat', (a.chat ?? []).map(({ id: _auto, ...c }) => ({ ...c, project_id: project.id, images: '[]', conversation_id: ref(talkMap, c.conversation_id) })));
    report = { project: present(getProject(project.id), 'project'), pages: a.memory.length, tasks: a.tasks.length, parked, agents_made: made, agents_reused: reused, pipelines: pipeMap.size, pipelines_unpublished: unpublished, same_repository: same };
  });
  if (!report) throw new Error('the import wrote nothing');
  announce({ type: 'state' });
  return report;
}

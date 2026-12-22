import { describePipeline, describeStepTypes, pipelineSave, projectPipelineSet } from '../flows/pipelineCommands.js';
import { agentModelSaid } from '../agents/connections.js';
import { weightedOf } from '../shapes/tokens.shared.js';
import { describeStatuses, projectStatuses, projectStatusesSet } from '../fields/statuses.js';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { Context } from 'hono';
import {
  getMemory, getSetting, setSetting, getPipeline, getProject, getTask, listAgents, listEvents, listMemory, listPipelines, listProjects, listTasks,
  saveMemory, type MemoryKind, type Project, type Task,
} from '../db.js';
import { allows, run as execute, type Actor } from '../platform/command.js';
import { identify, mode, personByKey } from '../people/people.ee.js';
import { credentialHash } from '../platform/instanceKey.js';
import { pageLink } from '../knowledge/links.shared.js';
import { taskCreate, taskMessage, taskStop, taskUpdate } from '../tasks/taskCommands.js';
import { taskDiff } from '../platform/git.js';
import { m } from '../platform/i18n.js';
import { editSection, foundByMeaning, outline, readEntry, readSection } from '../knowledge/memory.js';
import { placeMemory } from '../db.js';
import { overRate, RPC_UNAUTHORIZED, serveMcp, type McpTool } from '../flows/bridge.js';
import { HTTP } from '../platform/http.js';
import { mapTools } from './operatorMap.js';

const DIFF_LIMIT = 20000;
const EVENTS_DEFAULT = 15;
const EVENTS_MAX = 100;
const EVENT_TEXT_CHARS = 1200;
const ISO_TIME_START = 11;
const ISO_TIME_END = 19;
const OPERATOR_KEY_BYTES = 24;
const MAX_AUTHOR_CHARS = 40;
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const project = (ref: unknown): Project => {
  const key = str(ref);
  const all = listProjects();
  const found = all.find((p) => p.id === key) ?? all.find((p) => p.name === key) ?? (!key && all.length === 1 ? all[0] : undefined);
  if (!found) throw new Error(`no project "${key}". Projects: ${all.map((p) => `${p.name} [${p.id}]`).join(', ') || 'none'}`);
  return found;
};
const task = (id: unknown): Task => { const t = getTask(str(id)); if (!t) throw new Error(m().taskNotFound); return t; };
const stageName = (t: Task) => (t.pipeline_id && t.stage_id ? getPipeline(t.pipeline_id)?.stages.find((s) => s.id === t.stage_id)?.name ?? '' : '');
const taskLine = (t: Task) => `[${t.id}] ${t.status}${stageName(t) ? ` @ ${stageName(t)}` : ''} — ${t.title}${t.activity ? ` (${t.activity})` : ''}${weightedOf(t) ? ` ${weightedOf(t)} tokens weighted by price, ${t.cache_read} of them read from cache` : ''}`;
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object' as const, properties, required });
const S = { type: 'string' };

type Outside = Extract<Actor, { kind: 'external' }>;
export const operatorTools: McpTool<Outside>[] = [
  { name: 'projects', effect: 'read', description: 'List DuckDock projects with their repository, base branch, slots, check command and task counts by status.', inputSchema: obj({}),
    run: () => listProjects().map((p) => {
      const counts: Record<string, number> = {};
      for (const t of listTasks()) if (t.project_id === p.id) counts[t.status] = (counts[t.status] ?? 0) + 1;
      return `${p.name} [${p.id}] ${p.repo_path} · base ${p.base_branch} · slots ${p.slots} · check: ${p.check_command || '—'} · prepare: ${p.prepare_command || '—'} · ${Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(', ') || 'no tasks'}`;
    }).join('\n') || 'no projects' },
  { name: 'tasks', effect: 'read', description: 'List the tasks of a project: id, status, current pipeline stage, title, activity, cost. Pass status to filter (backlog, ready, running, review, done).', inputSchema: obj({ project: { ...S, description: 'Project id or name; may be omitted when there is one project' }, status: S }),
    run: ({ project: ref, status }) => { const p = project(ref); const list = listTasks().filter((t) => t.project_id === p.id && (!str(status) || t.status === str(status))); return list.map(taskLine).join('\n') || 'no tasks'; } },
  { name: 'task', effect: 'read', description: 'One task in detail: description, status, stage, branch, worktree and its latest events (agent messages, verdicts, checks, operator messages). `events` is how many of the latest events to return.', inputSchema: obj({ id: S, events: { type: 'number' } }, ['id']),
    run: ({ id, events }) => {
      const t = task(id);
      const n = Math.max(0, Math.min(EVENTS_MAX, Number(events ?? EVENTS_DEFAULT)));
      const log = listEvents(t.id).slice(-n).map((e) => `- ${new Date(e.ts).toISOString().slice(ISO_TIME_START, ISO_TIME_END)} [${e.kind}] ${e.actor}: ${e.text.length > EVENT_TEXT_CHARS ? `${e.text.slice(0, EVENT_TEXT_CHARS)}…` : e.text}`);
      return [taskLine(t), `branch: ${t.branch ?? '—'} · worktree: ${t.worktree ?? '—'} · turns: ${t.turns}`, `## Description\n${t.description || '—'}`, `## Latest events\n${log.join('\n') || '—'}`].join('\n\n');
    } },
  { name: 'task_create', effect: 'write', description: 'Create a task in a project. It lands in the backlog; pass start: true to queue it for the dispatcher at once. The brief (objective: why it exists; deliver: what it hands back; write_scope: where it may change things; check: how to check it) and the description together must be self-contained: the agent that takes it knows only the project memory and this text. `pipeline` is a pipeline id or name; the project default is used when omitted.', inputSchema: obj({ project: S, title: S, objective: S, deliver: S, write_scope: S, check: S, description: S, pipeline: S, start: { type: 'boolean' } }, ['title', 'description']),
    run: ({ project: ref, title, description, pipeline, start, objective, deliver, write_scope, check }, author) => {
      const t = execute(taskCreate, { project_id: project(ref).id, title, description: str(description), brief: { objective: str(objective), deliver: str(deliver), scope: str(write_scope), check: str(check) }, pipeline: str(pipeline) || null, start: start === true }, author);
      const pipe = getPipeline(t.pipeline_id);
      return `created ${t.id}${pipe ? ` on pipeline "${pipe.name}"` : ''}${t.status === 'ready' ? ', queued' : ', in backlog'}`;
    } },
  { name: 'task_start', effect: 'write', description: 'Queue a backlog task: the dispatcher starts it when a slot is free.', inputSchema: obj({ id: S }, ['id']),
    run: ({ id }, author) => { const t = execute(taskUpdate, { id: task(id).id, status: 'ready' }, author); return `queued ${t.id}`; } },
  { name: 'task_message', effect: 'write', description: 'Send a message to the task as the operator: an answer to the agent\'s question, a clarification or a rework request. It continues the agent\'s session; a task that is not running is queued.', inputSchema: obj({ id: S, text: S }, ['id', 'text']),
    run: ({ id, text }, author) => { execute(taskMessage, { id: task(id).id, text: str(text) }, author); return 'sent'; } },
  { name: 'task_stop', effect: 'destructive', description: 'Stop the agent that is working on the task. The task stays, with its worktree.', inputSchema: obj({ id: S }, ['id']),
    run: ({ id }, author) => { const t = task(id); return execute(taskStop, { id: t.id }, author).stopped ? `stopped ${t.id}` : 'no agent was running'; } },
  { name: 'task_diff', effect: 'read', description: 'The full change of a task against the base branch, as a git diff (cut when very long).', inputSchema: obj({ id: S }, ['id']),
    run: async ({ id }) => { const t = task(id); const p = getProject(t.project_id); if (!p) throw new Error('no project'); const d = await taskDiff(p, t); return d ? (d.length > DIFF_LIMIT ? `${d.slice(0, DIFF_LIMIT)}\n… (cut: ${d.length} chars in all)` : d) : 'no changes'; } },
  { name: 'agents', effect: 'read', description: 'List the agents DuckDock can run: id, name, role, runtime, model.', inputSchema: obj({}),
    run: () => listAgents().map((a) => `[${a.id}] ${a.name} — ${a.about || a.role} · ${a.runtime} ${agentModelSaid(a)}${a.browser ? ' · browser' : ''}${a.read_only ? ' · read only' : ''}`).join('\n') || 'no agents' },
  { name: 'workflow', effect: 'read', description: 'How a project works: its statuses (board columns), every pipeline step by step with where each outcome leads, and the step types a pipeline can be built from.', inputSchema: obj({ project: S }),
    run: ({ project: ref }) => { const p = project(ref); return `Statuses of ${p.name}: ${describeStatuses(projectStatuses(p))}\nDefault pipeline: ${p.pipeline_id ?? 'none'}\n\n${listPipelines().map(describePipeline).join('\n\n') || 'no pipelines'}\n\nStep types:\n${describeStepTypes()}`; } },
  { name: 'statuses_save', effect: 'write', description: projectStatusesSet.description, inputSchema: obj({ project: S, statuses: { type: 'array', items: obj({ id: S, name: S, color: S, state: S }, ['name', 'state']) } }, ['statuses']),
    run: ({ project: ref, statuses }, author) => describeStatuses(execute(projectStatusesSet, { project_id: project(ref).id, statuses }, author)) },
  { name: 'pipeline_save', effect: 'destructive', description: pipelineSave.description, inputSchema: obj({ id: S, name: S, project: { ...S, description: 'The project whose statuses the steps name' }, max_loops: { type: 'number' }, make_default: { type: 'boolean' }, steps: { type: 'array', items: obj({ name: S, type: S, agent: { ...S, description: 'Agent id or name' }, status: S, next: { type: 'object' } }, ['name', 'type']) } }, ['name', 'steps']),
    run: ({ id, name, project: ref, max_loops, make_default, steps }, author) => {
      const actor = author;
      const p = project(ref);
      const saved = execute(pipelineSave, { ...(str(id) ? { id: str(id) } : {}), name, project_id: p.id, ...(max_loops === undefined ? {} : { max_loops }), steps }, actor);
      if (make_default === true) execute(projectPipelineSet, { project_id: p.id, pipeline: saved.id }, actor);
      return describePipeline(saved);
    } },
  { name: 'memory_list', effect: 'read', description: 'The project memory index: plan, decisions and notes with ids, versions and authors.', inputSchema: obj({ project: S }),
    run: ({ project: ref }) => listMemory(project(ref).id).map((e) => `[${e.id}] ${e.kind}${e.status === 'obsolete' ? ' (obsolete)' : ''}: ${e.title} · v${e.version} · ${e.author}`).join('\n') || 'empty' },
  { name: 'memory_search', effect: 'read', description: 'Search the project memory by words and, when search by meaning is set up, by meaning.', inputSchema: obj({ project: S, query: S }, ['query']),
    run: ({ project: ref, query }) => foundByMeaning(project(ref).id, str(query)) },
  { name: 'memory_read', effect: 'read', description: 'Read a memory entry in full, or one section of it. Pass outline: true to get only the section ids, headings and first lines.', inputSchema: obj({ id: S, section: S, outline: { type: 'boolean' } }, ['id']),
    run: ({ id, section, outline: only }) => { const e = getMemory(str(id)); if (!e) return m().memoryNotFound; return only === true ? outline(e) : str(section) ? readSection(e, str(section)) : `${readEntry(e)}\n\n(version ${e.version})`; } },
  { name: 'memory_save', effect: 'destructive', description: 'Create a memory entry (kind plan, decision or note), or rewrite one by id. Saving a plan replaces the project plan. For a change to part of an entry use memory_edit_section.', inputSchema: obj({ project: S, kind: { type: 'string', enum: ['plan', 'decision', 'note'] }, title: S, body: { type: 'string', description: 'Markdown. To link another entry write [its title](/p/<project id>/memory?page=<entry id>).' }, id: S, parent: { type: 'string', description: 'For a new entry: id of the entry to put it under' } }, ['kind', 'title', 'body']),
    run: ({ project: ref, kind, title, body, id, parent }, author) => {
      if (kind !== 'plan' && kind !== 'decision' && kind !== 'note') throw new Error('kind must be plan, decision or note');
      const existing = str(id) ? getMemory(str(id)) : undefined;
      const pid = existing?.project_id ?? project(ref).id;
      const saved = saveMemory({ ...(existing ? { id: existing.id } : {}), project_id: pid, kind: kind as MemoryKind, title: str(title), body: str(body), author: author.name, origin: 'agent', ...(str(parent) ? { parent_id: str(parent) } : {}) });
      return `saved ${saved.id} version ${saved.version}; link: ${pageLink(pid, saved.id)}`;
    } },
  { name: 'memory_move', effect: 'write', description: 'Put a memory entry under another entry, or at the top level when parent is omitted.', inputSchema: obj({ id: S, parent: S }, ['id']),
    run: ({ id, parent }) => { const e = getMemory(str(id)); if (!e) return m().memoryNotFound; placeMemory(e.id, { parent_id: str(parent) || null }); return `moved ${e.id}`; } },
  { name: 'memory_edit_section', effect: 'write', description: 'Rewrite one section of a memory entry and leave the rest untouched. `section` is an id from memory_read with outline: true; to add a section omit it and pass `heading`.', inputSchema: obj({ id: S, section: S, heading: S, body: S }, ['id', 'body']),
    run: ({ id, section, heading, body }, author) => { const e = getMemory(str(id)); if (!e) return m().memoryNotFound; return editSection({ projectId: e.project_id, taskId: null, author: author.name, origin: 'agent' }, e.id, str(section) || undefined, str(heading) || undefined, { body: String(body ?? '') }); } },
  ...mapTools(project),
];

const KEY_HASH = 'operator_key_hash';
const OPERATOR_CALLER = 'operator';
const LOCAL_HEADER = 'x-duckdock-local';
export function newOperatorKey(): string {
  const key = randomBytes(OPERATOR_KEY_BYTES).toString('hex');
  setSetting(KEY_HASH, credentialHash(key));
  return key;
}
export const operatorKeyIssued = (): boolean => !!getSetting(KEY_HASH);
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
function holdsOperatorKey(given: string): boolean {
  const stored = getSetting(KEY_HASH);
  return !!given && !!stored && same(credentialHash(given), stored);
}
const machineOperator = (c: Context) => identify({ localKey: c.req.header(LOCAL_HEADER) }) !== null;

export async function handleOperator(c: Context): Promise<Response> {
  const origin = c.req.header('origin');
  if (origin && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return c.json({ error: 'forbidden origin' }, HTTP.forbidden);
  const given = (c.req.header('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const machine = machineOperator(c);
  const person = mode() === 'shared' && !machine ? personByKey(given) : undefined;
  if (!machine && (mode() === 'shared' ? !person : !holdsOperatorKey(given))) return c.json({ jsonrpc: '2.0', id: null, error: { code: RPC_UNAUTHORIZED, message: 'missing or wrong access key' } }, HTTP.unauthorized, { 'www-authenticate': 'Bearer' });
  const author = (c.req.header('x-duckdock-author') ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, MAX_AUTHOR_CHARS) || 'Claude Code';
  const outside: Outside = { kind: 'external', name: person?.name ?? author, ...(person ? { person } : {}) };
  return overRate(c, person?.id ?? OPERATOR_CALLER) ?? serveMcp(c, operatorTools.filter((tool) => allows(outside, tool.effect ?? 'destructive')), outside, 'duckdock-operator');
}

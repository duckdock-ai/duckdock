import { freeSlug } from '../platform/slug.shared.js';
import { z } from 'zod';
import { listOf, readJson } from '../platform/stored.js';
import { PASS } from '../shapes/pipeline.shared.js';
import { CommandError, define } from '../platform/command.js';
import { getProject, updateProject, START, type Pipeline, type Project, type Status, type Task } from '../db.js';
import { m } from '../platform/i18n.js';
import { projectSettingsForm } from '../platform/settingPlaces.shared.js';

export interface ProjectStatus { id: string; name: string; color: string; state: Status }

export const STATES: Status[] = ['backlog', 'ready', 'running', 'review', 'blocked', 'done'];
export const STATUS_COLORS = ['gray', 'blue', 'orange', 'purple', 'green', 'red', 'yellow'];
const DEFAULT_COLOR: Record<Status, string> = { backlog: 'gray', ready: 'blue', running: 'orange', review: 'purple', done: 'green', blocked: 'red' };
const MAX_STATUSES = 24;
const MAX_NAME_CHARS = 40;
const MAX_ID_CHARS = 40;
const AT_STEP: Status[] = ['ready', 'running', 'review'];

const builtIn = (state: Status): ProjectStatus => ({ id: state, name: m().statusNames[state], color: DEFAULT_COLOR[state], state });
export const defaultStatuses = (): ProjectStatus[] => STATES.map(builtIn);

const slug = (name: string, taken: Set<string>) => freeSlug(name, taken, 's');

const statusInput = z.object({ id: z.string().trim().max(MAX_ID_CHARS).optional(), name: z.string().trim().min(1).max(MAX_NAME_CHARS), color: z.string().optional(), state: z.enum(['backlog', 'ready', 'running', 'review', 'done', 'blocked']) });

export function parseStatuses(raw: unknown): ProjectStatus[] {
  const taken = new Set<string>();
  const out: ProjectStatus[] = [];
  for (const s of readJson(raw, listOf(statusInput, MAX_STATUSES), [])) {
    const id = s.id && !taken.has(s.id) ? s.id : slug(s.name, taken);
    taken.add(id);
    out.push({ id, name: s.name, color: s.color && STATUS_COLORS.includes(s.color) ? s.color : DEFAULT_COLOR[s.state], state: s.state });
  }
  for (const state of STATES) {
    if (out.some((s) => s.state === state)) continue;
    const missing = builtIn(state);
    const id = taken.has(missing.id) ? slug(missing.id, taken) : missing.id;
    const later = STATES.slice(STATES.indexOf(state) + 1);
    const at = out.findIndex((s) => later.includes(s.state));
    out.splice(at < 0 ? out.length : at, 0, { ...missing, id });
    taken.add(id);
  }
  return out;
}

export const projectStatuses = (project: Pick<Project, 'statuses'>): ProjectStatus[] => (project.statuses ? parseStatuses(project.statuses) : defaultStatuses());

export function statusOf(task: Task, project: Pick<Project, 'statuses'>, pipeline: Pipeline | null | undefined): ProjectStatus {
  const list = projectStatuses(project);
  const byState = list.find((s) => s.id === task.named_status && s.state === task.status) ?? list.find((s) => s.state === task.status) ?? builtIn(task.status);
  if (!pipeline || !AT_STEP.includes(task.status)) return byState;
  const stage = pipeline.stages.find((s) => s.id === task.stage_id);
  const named = stage?.status ? list.find((s) => s.id === stage.status) : undefined;
  if (!named) return byState;
  const first = pipeline.edges.find((e) => e.from === START && e.on === PASS)?.to;
  if (task.status === 'ready' && !task.worktree && stage?.id === first) return byState;
  return named;
}

export const describeStatuses = (list: ProjectStatus[]) => list.map((s) => `${s.name} [${s.id}] = ${s.state}`).join('; ');

export const projectStatusesSet = define({
  name: 'project.statuses',
  lead: 'draft',
  form: () => projectSettingsForm(['statuses']),
  effect: 'write',
  description: `Set the statuses (board columns) of a project, in board order. Each status has a name, a colour (${STATUS_COLORS.join(', ')}) and the engine state it stands for: backlog (not handed to agents yet), ready (waits for a free slot), running (an agent or DuckDock works on it, at any step: analysis, development, a review done by an agent), review (waits for a person's decision), done, blocked (stopped, needs attention). Every engine state needs at least one status; the first status of a state is where tasks in that state are shown unless their pipeline step names another. Pass an id to keep an existing status.`,
  input: z.object({ project_id: z.string(), statuses: z.array(statusInput).min(1).max(MAX_STATUSES) }),
  run: ({ project_id, statuses }) => {
    if (!getProject(project_id)) throw new CommandError('not_found', m().projectMissing);
    const list = parseStatuses(statuses);
    updateProject(project_id, { statuses: JSON.stringify(list) });
    return list;
  },
});

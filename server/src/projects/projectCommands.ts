import { queueChanged } from '../platform/lifecycle.js';
import { z } from 'zod';
import { parseRules } from '../people/attention.js';
import { CommandError, define, mayManage, run, type Actor } from '../platform/command.js';
import { deleteProject, getProject, listTasks, updateProject } from '../db.js';
import { ISOLATION } from '../shapes/isolation.shared.js';
import { branchesOf } from '../platform/git.js';
import { m } from '../platform/i18n.js';
import { parseLinks } from './linked.js';
import { mode } from '../people/people.ee.js';
import { parseProperties } from '../fields/properties.js';
import { browse, pickFolder, picksNatively, workspaceKind } from './sources.js';
import { projectStatusesSet } from '../fields/statuses.js';
import { repositoryFacts } from './repository.js';
import { carriedPath, MAX_CARRIED } from './carried.js';
import { namedCommands } from './namedCommands.js';

const MAX_ARCHIVE_DAYS = 365;

export const manage = (actor: Actor) => { if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage); };
function managed(id: string, actor: Actor) {
  manage(actor);
  const project = getProject(id);
  if (!project) throw new CommandError('not_found', m().projectMissing);
  return project;
}

export async function orRefuse<T>(work: () => T | Promise<T>): Promise<T> {
  try { return await work(); }
  catch (e) { throw e instanceof CommandError ? e : new CommandError('invalid', e instanceof Error ? e.message : String(e)); }
}


let stopWork: (projectId: string) => void = () => {};
export function onProjectDelete(stop: (projectId: string) => void) { stopWork = stop; }

export const sourceFolders = define({
  name: 'source.folders',
  effect: 'read',
  description: 'The folders inside a folder of the machine DuckDock runs on (the home folder when no path is given), each marked when it is a git repository. For picking the repository of a new project.',
  input: z.object({ path: z.string().optional() }),
  run: ({ path }, actor) => { manage(actor); return orRefuse(() => ({ ...browse(path), native: picksNatively() && mode() === 'local' })); },
});

export const sourcePick = define({
  name: 'source.pick',
  lead: 'never',
  effect: 'read',
  description: 'Open the folder chooser of the machine DuckDock runs on, starting from a folder, and give back the folder the person chose (null when they cancelled). Only where the machine has one and only for the person sitting at it.',
  input: z.object({ from: z.string().optional() }),
  run: ({ from }, actor) => {
    manage(actor);
    if (!picksNatively() || mode() !== 'local') throw new CommandError('invalid', m().noFolderChooser);
    return orRefuse(() => pickFolder(from, m().chooseProjectFolder));
  },
});



const MAX_HOSTS = 100;
const MAX_HOST_CHARS = 253;
const hostRule = z.string().trim().toLowerCase().max(MAX_HOST_CHARS).regex(/^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/);

export const projectRepository = define({
  name: 'project.repository',
  effect: 'read',
  description: 'What the repository of a project says about itself: the remote address and its host, the default branch (the remote HEAD, else the configured or usual name), how far the base branch is ahead of and behind the remote as of the last fetch, and the prepare and check commands its files suggest (lock file, package scripts, Cargo, Go, Python, Makefile). Nothing is fetched and nothing is changed; accept a suggestion with project.update.',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor) => {
    const project = managed(id, actor);
    return { ...(await repositoryFacts(project.repo_path, project.base_branch)), workspace: workspaceKind(project.repo_path) };
  },
});

export const projectBranches = define({
  name: 'project.branches',
  effect: 'read',
  description: 'The branches of the repository of a project that can be its base branch, and which one is the base now. Branches DuckDock made for tasks are left out.',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor) => {
    const project = managed(id, actor);
    return { base: project.base_branch, branches: await branchesOf(project.repo_path) };
  },
});

const ICON_LENGTH = 8;
const PROJECT_FIELDS = ['slots', 'pipeline_id', 'base_branch', 'archive_days', 'check_command', 'prepare_command', 'isolation', 'agents_start', 'hosts', 'carried', 'commands', 'task_budget_tokens', 'daily_budget_tokens'] as const;
const unique = (list: string[]) => JSON.stringify([...new Set(list)]);
interface Extras { isolation?: string; agents_start?: string; hosts?: string[]; carried?: string[]; task_budget_tokens?: number; daily_budget_tokens?: number }
function extrasOf({ isolation, agents_start, hosts, carried, task_budget_tokens, daily_budget_tokens }: Extras) {
  return {
    ...(isolation ? { isolation } : {}),
    ...(agents_start ? { agents_start } : {}),
    ...(hosts ? { hosts: unique(hosts) } : {}),
    ...(carried ? { carried: unique(carried) } : {}),
    ...(task_budget_tokens !== undefined ? { task_budget_tokens } : {}),
    ...(daily_budget_tokens !== undefined ? { daily_budget_tokens } : {}),
  };
}

export const projectUpdate = define({
  name: 'project.update',
  touches: (given) => PROJECT_FIELDS.filter((field) => given[field] !== undefined).map((field) => ({ kind: 'setting' as const, id: field, act: 'changes' as const })),
  effect: 'write',
  description: 'Change the settings of a project: name, icon (one emoji shown beside the name; empty for none), slots (agents at once), archive_days (how long finished tasks stay on the board, 0 for always), base_branch, pipeline_id (null for none), check_command, carried (paths inside the repository that git ignores, such as .env, copied into the fresh working copy of every task before the prepare command; a path git does not ignore is not copied), task_budget_tokens and daily_budget_tokens (limits in tokens the model reported for one task and for the project per day, 0 for none; a run does not start past a limit), prepare_command (run once in the fresh working copy of every task before its first agent, for example to install dependencies; empty for none), isolation (on: the shell of an agent may write only inside the working copy of its task and reach only the hosts listed; off: no such limit), agents_start (on: subtasks a task agent proposes start at once within slots and budgets), hosts (names the shell of an isolated agent may reach, such as registry.npmjs.org or *.github.com), notify (for each kind of task notice: decision, question, stopped, merged, whether it wakes the lead agent, as {"decision": {"lead": true}}; how each person is told is their own notification settings), properties (of its tasks), links (to other projects), statuses (board columns). Only what is given changes.',
  input: z.object({
    id: z.string(),
    name: z.string().optional(),
    slots: z.number().optional(),
    archive_days: z.number().int().min(0).optional(),
    base_branch: z.string().optional(),
    pipeline_id: z.string().nullable().optional(),
    check_command: z.string().trim().optional(),
    prepare_command: z.string().trim().optional(),
    icon: z.string().transform((icon) => icon.trim().slice(0, ICON_LENGTH)).optional(),
    isolation: z.enum(ISOLATION).optional(),
    agents_start: z.enum(ISOLATION).optional(),
    hosts: z.array(hostRule).max(MAX_HOSTS).optional(),
    carried: z.array(carriedPath).max(MAX_CARRIED).optional(),
    commands: namedCommands.optional().describe('Named commands of the project a person starts with one click, such as a dev server: each has a name and a shell line. The whole list is replaced.'),
    task_budget_tokens: z.number().int().min(0).optional(),
    daily_budget_tokens: z.number().int().min(0).optional(),
    notify: z.record(z.string(), z.unknown()).optional(),
    properties: z.array(z.unknown()).optional(),
    links: z.array(z.unknown()).optional(),
    statuses: z.unknown().optional(),
  }),
  run: async (input, actor) => {
    manage(actor);
    const { id } = input;
    const repo = getProject(id)?.repo_path;
    if (input.base_branch && repo && !(await branchesOf(repo)).includes(input.base_branch)) throw new CommandError('invalid', m().noSuchBranch(input.base_branch));
    if (input.statuses !== undefined) run(projectStatusesSet, { project_id: id, statuses: input.statuses }, actor);
    updateProject(id, {
      ...(input.name ? { name: input.name } : {}),
      ...(input.slots ? { slots: Math.max(1, input.slots) } : {}),
      ...(input.archive_days !== undefined ? { archive_days: Math.min(input.archive_days, MAX_ARCHIVE_DAYS) } : {}),
      ...(input.base_branch ? { base_branch: input.base_branch } : {}),
      ...(input.pipeline_id !== undefined ? { pipeline_id: input.pipeline_id || null } : {}),
      ...(input.check_command !== undefined ? { check_command: input.check_command } : {}),
      ...(input.prepare_command !== undefined ? { prepare_command: input.prepare_command } : {}),
      ...(input.icon !== undefined ? { icon: input.icon } : {}),
      ...extrasOf(input),
      ...(input.commands ? { commands: JSON.stringify(input.commands) } : {}),
      ...(input.notify !== undefined ? { notify: JSON.stringify(parseRules(input.notify)) } : {}),
      ...(input.properties !== undefined ? { properties: JSON.stringify(parseProperties(input.properties)) } : {}),
      ...(input.links !== undefined ? { links: JSON.stringify(parseLinks(input.links, id).filter((l) => getProject(l.project_id))) } : {}),
    });
    queueChanged();
    return { ok: true };
  },
});

export const projectDelete = define({
  name: 'project.delete',
  effect: 'destructive',
  description: 'Delete a project with its tasks, knowledge and conversations. The repository, its branches and working copies on disk are left alone. Refused while an agent is working in the project.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => {
    manage(actor);
    if (listTasks().some((t) => t.project_id === id && t.status === 'running')) throw new CommandError('invalid', m().agentStillRunning);
    stopWork(id);
    deleteProject(id);
    return { ok: true };
  },
});


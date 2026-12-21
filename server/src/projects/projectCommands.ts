import { projectGateShape } from './projectGate.js';
import { riskPathsShape } from './riskPaths.js';
import { queueChanged } from '../platform/lifecycle.js';
import { z } from 'zod';
import { parseRules } from '../people/attention.js';
import { CommandError, define, isPerson, mayManage, run, type Actor } from '../platform/command.js';
import { cutRules } from '../agents/adapters/projectRules.js';
import { deleteProject, getProject, listTasks, placeChoice, updateProject } from '../db.js';
import { ISOLATION } from '../shapes/isolation.shared.js';
import { KEEP_COPIES } from '../shapes/copies.shared.js';
import { branchesOf, hasBranchNow } from '../platform/git.js';
import { m } from '../platform/i18n.js';
import { parseLinks } from './linked.js';
import { mode } from '../people/people.ee.js';
import { desktopBarred } from '../platform/opener.js';
import { parseProperties } from '../fields/properties.js';
import { homedir } from 'node:os';
import { browse, pickFolder, picksNatively, recentRepos, workspaceKind } from './sources.js';
import { projectStatusesSet } from '../fields/statuses.js';
import { repositoryFacts, startersOf } from './repository.js';
import { QUEUE_OVERLAPS } from '../shapes/touched.shared.js';
import { carriedPath, MAX_CARRIED } from './carried.js';
import { namedCommands } from './namedCommands.js';
import { projectSettingsForm } from '../platform/settingPlaces.shared.js';
import { allowedHosts } from './hosts.js';
import type { DraftForm } from '../platform/draft.shared.js';

const MAX_ARCHIVE_DAYS = 365;
const KEEP_WORD = 'keep';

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

export const sourceRecent = define({
  name: 'source.recent',
  effect: 'read',
  description: 'The git repositories on the machine DuckDock runs on that changed last, newest first: the folders in the home folder and in the usual places for code (Projects, code, src, dev and the like). For offering a project folder in one click.',
  input: z.object({}),
  run: (_input, actor) => { manage(actor); return { repos: recentRepos(homedir()) }; },
});

export const projectStarters = define({
  name: 'project.starters',
  effect: 'read',
  description: 'What a person could ask the lead agent first in this project, chosen from its repository, each with the detail it names: agents (no AGENTS.md or CLAUDE.md yet), tests (the check command), explain (the top folders), commit (the subject of the last commit), ci (no CI configuration; the check command), readme (no README), plan (the repository is empty).',
  input: z.object({ id: z.string() }),
  run: async ({ id }) => {
    const project = getProject(id);
    if (!project) throw new CommandError('not_found', m().projectMissing);
    return { starters: await startersOf(project.repo_path) };
  },
});

export const sourcePick = define({
  name: 'source.pick',
  lead: 'never',
  effect: 'read',
  description: 'Open the folder chooser of the machine DuckDock runs on, starting from a folder, and give back the folder the person chose (null when they cancelled). Only where the machine has one and only for the person sitting at it.',
  input: z.object({ from: z.string().optional() }),
  run: ({ from }, actor) => {
    manage(actor);
    if (!picksNatively() || mode() !== 'local') throw new CommandError('invalid', desktopBarred() ? m().noDialogsHere : m().noFolderChooser);
    return orRefuse(() => pickFolder(from, m().chooseProjectFolder));
  },
});



const MAX_HOSTS = 100;
const MAX_HOST_CHARS = 253;
const MAX_PORT = 65_535;
const NAMED_HOST = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const LOCAL_PORT = /^localhost:(\*|[1-9]\d{0,4})$/;
const localPortFits = (rule: string) => !LOCAL_PORT.test(rule) || rule.endsWith(':*') || Number(rule.split(':')[1]) <= MAX_PORT;
const hostRule = z.string().trim().toLowerCase().max(MAX_HOST_CHARS).refine((rule) => NAMED_HOST.test(rule) || LOCAL_PORT.test(rule)).refine(localPortFits);

export const projectRepository = define({
  name: 'project.repository',
  effect: 'read',
  description: 'What the repository of a project says about itself: the remote address and its host, the default branch (the remote HEAD, else the configured or usual name), how far the base branch is ahead of and behind the remote as of the last fetch, the prepare and check commands its files suggest (lock file, package scripts, Cargo, Go, Python, Makefile), and rules_cut: the instruction files (AGENTS.md or .claude/AGENTS.md, CLAUDE.md) too large for agents to read whole, with their size and how much agents read, in KB. Nothing is fetched and nothing is changed; accept a suggestion with project.update.',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor) => {
    const project = managed(id, actor);
    return { ...(await repositoryFacts(project.repo_path, project.base_branch)), workspace: workspaceKind(project.repo_path), rules_cut: cutRules(project.repo_path) };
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
const PROJECT_FIELDS = ['slots', 'place_id', 'pipeline_id', 'base_branch', 'archive_days', 'copy_days', 'check_command', 'prepare_command', 'isolation', 'agents_start', 'repo_settings', 'hosts', 'carried', 'commands', 'task_budget_tokens', 'daily_budget_tokens', 'weekly_budget_tokens', 'gate', 'risk_paths', 'queue_overlaps'] as const;
const unique = (list: string[]) => JSON.stringify([...new Set(list)]);
interface Extras { copy_days?: number | 'keep' | undefined; isolation?: string; agents_start?: string; repo_settings?: string; hosts?: string[]; carried?: string[]; task_budget_tokens?: number; daily_budget_tokens?: number; weekly_budget_tokens?: number; gate?: unknown; risk_paths?: unknown }
function extrasOf({ isolation, agents_start, repo_settings, hosts, carried, task_budget_tokens, daily_budget_tokens, weekly_budget_tokens, copy_days, gate, risk_paths }: Extras) {
  return {
    ...(gate ? { gate: JSON.stringify(gate) } : {}),
    ...(risk_paths ? { risk_paths: JSON.stringify(risk_paths) } : {}),
    ...(isolation ? { isolation } : {}),
    ...(agents_start ? { agents_start } : {}),
    ...(repo_settings ? { repo_settings } : {}),
    ...(hosts ? { hosts: unique(hosts) } : {}),
    ...(carried ? { carried: unique(carried) } : {}),
    ...(task_budget_tokens !== undefined ? { task_budget_tokens } : {}),
    ...(daily_budget_tokens !== undefined ? { daily_budget_tokens } : {}),
    ...(weekly_budget_tokens !== undefined ? { weekly_budget_tokens } : {}),
    ...(copy_days !== undefined ? { copy_days: copy_days === KEEP_WORD ? KEEP_COPIES : Math.min(copy_days, MAX_ARCHIVE_DAYS) } : {}),
  };
}

interface HostsGiven { id: string; hosts?: string[] | undefined; remove_hosts?: string[] | undefined }
function hostsAfter({ id, hosts, remove_hosts }: HostsGiven): string[] | undefined {
  if (!hosts && !remove_hosts) return undefined;
  const project = getProject(id);
  const gone = new Set(remove_hosts ?? []);
  return [...new Set([...(project ? allowedHosts(project) : []), ...(hosts ?? [])])].filter((host) => !gone.has(host));
}
function settingsForm(input: HostsGiven & Record<string, unknown>): DraftForm {
  const form = projectSettingsForm(Object.entries(input).filter(([key, value]) => key !== 'id' && value !== undefined).map(([key]) => (key === 'remove_hosts' ? 'hosts' : key)));
  const after = hostsAfter(input);
  const project = getProject(input.id);
  if (!after || !project) return form;
  return { ...form, change: { field: 'hosts', before: allowedHosts(project).join('\n'), after: after.join('\n') } };
}

const personsOnly = (given: unknown, actor: Actor) => { if (given !== undefined && !isPerson(actor)) throw new CommandError('forbidden', m().riskPlacesPersonOnly); };
const trustByPerson = (repoSettings: string | undefined, actor: Actor) => { if (repoSettings !== undefined && (actor.kind === 'lead' || actor.kind === 'agent')) throw new CommandError('forbidden', m().onlyPersonRepoSettings); };

export const projectUpdate = define({
  name: 'project.update',
  lead: 'draft',
  form: settingsForm,
  touches: (given) => PROJECT_FIELDS.filter((field) => given[field] !== undefined || (field === 'hosts' && given.remove_hosts !== undefined)).map((field) => ({ kind: 'setting' as const, id: field, act: 'changes' as const })),
  effect: 'write',
  description: 'Change the settings of a project: name, icon (one emoji shown beside the name; empty for none), slots (agents at once), archive_days (how long finished tasks stay on the board, 0 for always), copy_days, base_branch, pipeline_id (null for none), check_command, carried (paths git ignores, such as .env, copied into the fresh working copy of every task before the prepare command), task_budget_tokens, daily_budget_tokens and weekly_budget_tokens (weighted token limits per task, per day and per seven days, 0 for none; see spend.project), prepare_command (run once in the fresh working copy of every task before its first agent, for example to install dependencies; empty for none), isolation (on: the shell of an agent may write only inside the working copy of its task and reach only the hosts listed; off: no such limit), agents_start (on: subtasks a task agent proposes start at once within slots and budgets), repo_settings (on: agents also load .claude/settings.json of the repository, hooks included; off by default; only a person changes it), hosts (names to add to the hosts the shell of an isolated agent may reach, such as registry.npmjs.org or *.github.com), remove_hosts (names to take off that list), notify (for each kind of task notice: decision, question, stopped, merged, whether it wakes the lead agent, as {"decision": {"lead": true}}; how each person is told is their own notification settings), properties (of its tasks), links (to other projects), statuses (board columns). Only what is given changes.',
  input: z.object({
    id: z.string(),
    name: z.string().optional(),
    slots: z.number().optional(),
    archive_days: z.number().int().min(0).optional(),
    copy_days: z.union([z.literal('keep'), z.number().int().min(0)]).optional().describe('How many days the working copy of a finished task stays before DuckDock removes it; 0 at once; keep: never by age. A copy with uncommitted work stays until project.copies_clean.'),
    base_branch: z.string().optional(),
    pipeline_id: z.string().nullable().optional(),
    place_id: z.string().nullable().optional().describe('Where the agents and DuckDock\'s own steps of the project\'s tasks run: a place id from place.list; null or local for this machine. A task keeps the place it started on.'),
    check_command: z.string().trim().optional(),
    prepare_command: z.string().trim().optional(),
    icon: z.string().transform((icon) => icon.trim().slice(0, ICON_LENGTH)).optional(),
    isolation: z.enum(ISOLATION).optional(),
    agents_start: z.enum(ISOLATION).optional(),
    queue_overlaps: z.enum(QUEUE_OVERLAPS).optional().describe('apart (the default): when several tasks wait for a free slot, one that changes none of the files a running task changes starts first, so tasks on the same files run one after another; priority still comes first, and overlapping tasks start when nothing else waits. together: by priority and age only.'),
    repo_settings: z.enum(ISOLATION).optional(),
    hosts: z.array(hostRule).max(MAX_HOSTS).optional(),
    remove_hosts: z.array(hostRule).max(MAX_HOSTS).optional(),
    carried: z.array(carriedPath).max(MAX_CARRIED).optional(),
    commands: namedCommands.optional().describe('Named commands of the project a person starts with one click, such as a dev server: each has a name and a shell line. The whole list is replaced.'),
    task_budget_tokens: z.number().int().min(0).optional(),
    daily_budget_tokens: z.number().int().min(0).optional(),
    weekly_budget_tokens: z.number().int().min(0).optional(),
    notify: z.record(z.string(), z.unknown()).optional(),
    properties: z.array(z.unknown()).optional(),
    links: z.array(z.unknown()).optional(),
    statuses: z.unknown().optional(),
    risk_paths: riskPathsShape.optional().describe('Sensitive places of the project that raise the risk of a task touching them: a path pattern (* within a folder, ** across folders, e.g. billing/** or .github/workflows/*), the level (medium or high) and why. The whole list is replaced; only a person changes it.'),
    gate: projectGateShape.optional().describe('The decision criteria of tasks without a pipeline, checked when such a task waits for a person to accept it: criteria in the form of a condition step (left, operator, right; left is usually a value such as {{evidence.check.status}} or {{evidence.review.open}}), combine (all or any) and block (true: the task cannot be accepted while unmet, except with a reason).'),
  }),
  run: (input, actor) => {
    manage(actor);
    trustByPerson(input.repo_settings, actor);
    personsOnly(input.risk_paths, actor);
    const { id } = input;
    const repo = getProject(id)?.repo_path;
    if (input.base_branch && repo && !hasBranchNow(repo, input.base_branch)) throw new CommandError('invalid', m().noSuchBranch(input.base_branch));
    if (input.statuses !== undefined) run(projectStatusesSet, { project_id: id, statuses: input.statuses }, actor);
    updateProject(id, {
      ...(input.name ? { name: input.name } : {}),
      ...(input.slots ? { slots: Math.max(1, input.slots) } : {}),
      ...(input.archive_days !== undefined ? { archive_days: Math.min(input.archive_days, MAX_ARCHIVE_DAYS) } : {}),
      ...(input.base_branch ? { base_branch: input.base_branch } : {}),
      ...(input.pipeline_id !== undefined ? { pipeline_id: input.pipeline_id || null } : {}),
      ...placeChoice(input.place_id),
      ...(input.check_command !== undefined ? { check_command: input.check_command } : {}),
      ...(input.prepare_command !== undefined ? { prepare_command: input.prepare_command } : {}),
      ...(input.icon !== undefined ? { icon: input.icon } : {}),
      ...(input.queue_overlaps ? { queue_overlaps: input.queue_overlaps } : {}),
      ...extrasOf({ ...input, hosts: hostsAfter(input) }),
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


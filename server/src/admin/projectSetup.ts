import { applyDefaultRules } from '../flows/ruleCommands.js';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { define, personOf, type Actor } from '../platform/command.js';
import { applyTemplate, DEFAULT_TEMPLATE, PLAIN_FOLDER_TEMPLATE } from '../flows/permissionTemplates.js';
import { createProject, getProject, updateProject } from '../db.js';
import { inspectRepo } from '../platform/git.js';
import { m } from '../platform/i18n.js';
import { startHistory } from '../platform/folderHistory.js';
import { clone, initRepo, ownWorkspace } from '../projects/sources.js';
import { manage, orRefuse } from '../projects/projectCommands.js';
import { defaultProperties } from '../fields/properties.js';
import { addBugsView } from '../tasks/taskTypes.js';
import { importProject, parseParts } from './transfer.js';
import { cloneAccess } from './versionControl.js';

const DEFAULT_SLOTS = 2;

const source = { clone: z.string().optional(), connection: z.string().optional(), repo_path: z.string().optional(), init: z.boolean().optional(), own: z.boolean().optional() };
type Source = z.infer<z.ZodObject<typeof source>>;

async function cloned(address: string, connection: string | undefined, actor: Actor): Promise<string> {
  const { url, access } = await cloneAccess(address, connection, actor);
  return clone(url, access.env).catch((e: unknown) => { throw new Error(access.hide(e instanceof Error ? e.message : String(e))); });
}

interface Placed { folder: string; plain: boolean }
async function placeOf(from: Source, name: string, actor: Actor): Promise<Placed> {
  if (from.own) return { folder: await ownWorkspace(name), plain: false };
  if (from.clone) return { folder: await cloned(from.clone, from.connection, actor), plain: false };
  const folder = (from.repo_path ?? '').trim().replace(/\/+$/, '');
  if (from.init) { await initRepo(folder); return { folder, plain: false }; }
  if (existsSync(join(folder, '.git')) || (await inspectRepo(folder).then(() => true, () => false))) return { folder, plain: false };
  await startHistory(folder);
  return { folder, plain: true };
}

async function repoOf(from: Source, actor: Actor, name = ''): Promise<{ repo_path: string; base_branch: string; plain: boolean }> {
  const { folder, plain } = await placeOf(from, name, actor);
  return { repo_path: folder, base_branch: await inspectRepo(folder), plain };
}

export const projectCreate = define({
  name: 'project.create',
  effect: 'write',
  description: 'Create a project. `clone` is an address or a GitHub owner/name to clone; `connection` (a working GitHub or GitLab connection for that host, from source.hosts) signs the clone, so a private repository needs no login on this machine. `repo_path` is a folder on this machine: a repository is used as it is; a plain folder stays without git, and DuckDock keeps the history of its changes in its own data, so the diff, accepting and rolling back work the same; `init` makes the plain folder a repository instead. `own: true` makes a project without a folder of the person, for research and analysis: DuckDock keeps its files itself. A new project has no pipeline: each task goes to one agent chosen for it. The name is the folder name unless given.',
  input: z.object({ ...source, name: z.string().optional(), slots: z.number().optional() }),
  run: (input, actor) => {
    manage(actor);
    return orRefuse(async () => {
      const { repo_path, base_branch, plain } = await repoOf(input, actor, input.name);
      const project = createProject({ name: input.name || (input.own ? m().ownWorkspace : repo_path.split('/').pop() ?? ''), repo_path, base_branch, slots: input.slots || DEFAULT_SLOTS });
      addBugsView(project.id);
      updateProject(project.id, { properties: JSON.stringify(defaultProperties()) });
      applyTemplate(project.id, plain ? PLAIN_FOLDER_TEMPLATE : DEFAULT_TEMPLATE, personOf(actor)?.name ?? m().operator);
      applyDefaultRules(project.id);
      return getProject(project.id) ?? project;
    });
  },
});

export const projectImport = define({
  name: 'project.import',
  grants: true,
  effect: 'write',
  description: 'Create a project from an exported archive on a repository named as in project.create. `parts` chooses what to take: knowledge, tasks, pipelines, chat; all of them unless given.',
  input: z.object({ ...source, archive: z.unknown(), name: z.string().optional(), parts: z.union([z.array(z.string()), z.string()]).optional() }),
  run: (input, actor) => {
    manage(actor);
    return orRefuse(async () => {
      const { repo_path, base_branch, plain } = await repoOf(input, actor);
      const report = await importProject(input.archive, { repoPath: repo_path, baseBranch: base_branch, name: input.name, parts: parseParts(input.parts), actor });
      applyTemplate(report.project.id, plain ? PLAIN_FOLDER_TEMPLATE : DEFAULT_TEMPLATE, personOf(actor)?.name ?? m().operator);
      applyDefaultRules(report.project.id);
      return report;
    });
  },
});


import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { getProject, getTask, openNoticesOf, type Project } from '../db.js';
import { stepType } from '../flows/steps.js';
import { raise, settle } from '../people/attention.js';
import { CommandError, define, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { when } from '../platform/lifecycle.js';
import { manage } from '../projects/projectCommands.js';
import { PASS } from '../shapes/pipeline.shared.js';
import { filesAtBranch, filesInFolder, type ProcessFiles } from './processFormat.js';
import { baseAt, resolveLayer, type Resolved } from './processLayers.js';
import { git } from '../platform/git.js';
import { stableJson } from '../shapes/stableJson.shared.js';
import type { ProcessModel } from './processModel.js';
import { yamlFormat } from './processYaml.js';
import { processOf } from './processOf.js';
import { carriedOut, planSteps, refusedShared, shownItems, type PlanResult } from './processPlan.js';

const FORMAT = yamlFormat;
const driftSubject = (projectId: string) => `process-file:${projectId}`;

function projectOf(id: string): Project {
  const project = getProject(id);
  if (!project) throw new CommandError('not_found', m().projectMissing);
  return project;
}

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
function readFiles(files: ProcessFiles): ProcessModel {
  try { return resolveLayer(FORMAT.read(files), null).model; } catch (e) { throw new CommandError('invalid', said(e)); }
}

const ORIGIN = 'origin';
const ROOT_DIR = '.';
const ownRemote = (project: Project) => git(project.repo_path, 'remote', 'get-url', ORIGIN).then((url) => url.trim(), () => '');
const filesRef = (files: ProcessFiles) => new Bun.CryptoHasher('sha256').update(stableJson(files)).digest('hex');

export interface LayerAt { resolved: Resolved; base: ProcessFiles; refs: { base: string; layer: string } }
export async function layerAt(project: Project, folder: string): Promise<LayerAt> {
  const files = filesInFolder(folder, FORMAT);
  const read = FORMAT.read(files);
  if (read.kind !== 'layer') throw new Error(m().processFile.layer.layer(m().processFile.layer.notALayer));
  const at = baseAt(read.layer, folder, await ownRemote(project));
  const base = at.kind === 'folder' ? filesInFolder(at.path, FORMAT) : await filesAtBranch(project.repo_path, project.base_branch, FORMAT, at.dir === ROOT_DIR ? '' : at.dir);
  const baseRef = at.kind === 'folder' ? filesRef(base) : (await git(project.repo_path, 'rev-parse', project.base_branch)).trim();
  return { resolved: resolveLayer(FORMAT.read(base), read.layer), base, refs: { base: baseRef, layer: filesRef(files) } };
}

export interface Applying { actor: Actor; dry: boolean; also: string[]; lenient: boolean }
export function applyProcess(project: Project, file: ProcessModel, how: Applying): PlanResult {
  const { steps, unchecked } = planSteps(project, file, how.lenient);
  const items = shownItems(steps);
  const blocked = how.dry ? undefined : refusedShared(steps, how.also);
  if (blocked) throw new CommandError('conflict', m().processFile.shared(blocked.name, blocked.shared.map((one) => one.name).join(', ')));
  const refused = carriedOut(steps, how.actor, how.dry);
  if (refused && !how.dry) throw new CommandError('invalid', m().processFile.refused(refused.item.name, refused.message));
  if (!how.dry) settle(driftSubject(project.id));
  return { items, refused, unchecked };
}

export const processExport = define({
  name: 'process_file.export',
  effect: 'read',
  description: `The process of a project as the files kept in its repository under ${FORMAT.dir}: settings, statuses, properties, pipelines, places, rule sets, rules, permission rules and agents. Connections and secrets are named, never written.`,
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }) => ({ files: FORMAT.write(processOf(projectOf(project_id))) }),
});

export const processRead = define({
  name: 'process_file.read',
  effect: 'read',
  description: `The process files as they are committed on the base branch of the project's repository under ${FORMAT.dir}, by path, and the path of the main file. Empty files when the repository has none: process_file.import then has nothing to bring in.`,
  input: z.object({ project_id: z.string() }),
  run: async ({ project_id }) => {
    const project = projectOf(project_id);
    return { main: FORMAT.main, files: await filesAtBranch(project.repo_path, project.base_branch, FORMAT) };
  },
});

export const processWrite = define({
  name: 'process_file.write',
  effect: 'write',
  lead: 'ask',
  description: `Write the process of a project into its folder under ${FORMAT.dir}, replacing the process files there, for a person to review and commit.`,
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }, actor) => {
    manage(actor);
    const project = projectOf(project_id);
    const files = FORMAT.write(processOf(project));
    for (const path of Object.keys(filesInFolder(project.repo_path, FORMAT))) rmSync(join(project.repo_path, path), { force: true });
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(project.repo_path, path)), { recursive: true });
      writeFileSync(join(project.repo_path, path), text);
    }
    return { folder: project.repo_path, files: Object.keys(files) };
  },
});

export const processImport = define({
  name: 'process_file.import',
  effect: 'write',
  grants: true,
  lead: 'draft',
  description: `Bring the process files into a project through the same commands as the interface, all in one go: every item is checked and saved, and the first refusal leaves everything as it was. files are the files by path; folder is a folder on this machine to read them from; without either the files are read from the base branch. dry: only plan and try, change nothing; the plan lists removals and changes that widen what agents may do first, and the projects a shared pipeline or agent also changes. also: the ids of the other projects the person agrees to change.`,
  input: z.object({ project_id: z.string(), files: z.record(z.string(), z.string()).optional(), folder: z.string().optional(), dry: z.boolean().default(false), also: z.array(z.string()).default([]) }),
  run: (input, actor) => {
    manage(actor);
    const project = projectOf(input.project_id);
    const given = input.files ?? (input.folder ? filesInFolder(input.folder, FORMAT) : undefined);
    const read = given ? Promise.resolve(given) : filesAtBranch(project.repo_path, project.base_branch, FORMAT);
    return read.then((files) => applyProcess(project, readFiles(files), { actor, dry: input.dry, also: input.also, lenient: input.dry }));
  },
});

function changesAt(project: Project, files: ProcessFiles): { count: number; problem: string } {
  try { return { count: planSteps(project, resolveLayer(FORMAT.read(files), null).model, true).steps.length, problem: '' }; } catch (e) { return { count: 1, problem: said(e) }; }
}

export async function processDrift(projectId: string): Promise<void> {
  const project = getProject(projectId);
  if (!project) return;
  const subject = driftSubject(projectId);
  const files = await filesAtBranch(project.repo_path, project.base_branch, FORMAT);
  const { count, problem } = files[FORMAT.main] === undefined ? { count: 0, problem: '' } : changesAt(project, files);
  if (!count) { settle(subject); return; }
  if (openNoticesOf(projectId).some((one) => one.subject === subject)) return;
  raise({ project_id: projectId, subject, kind: 'improvement', title: m().processFile.driftTitle(project.name), text: problem || m().processFile.driftText(count, project.base_branch), people: [] });
}

when('stepFinished', ({ taskId, kind, outcome }) => {
  const task = getTask(taskId);
  if (!task || outcome !== PASS || stepType(kind)?.merges !== true) return;
  void processDrift(task.project_id).catch((e: unknown) => console.error('duckdock process file check failed:', e instanceof Error ? e.message : String(e)));
});

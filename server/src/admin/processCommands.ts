import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { getProject, getSetting, getTask, listPipelines, listProjects, openNoticesOf, recentChanges, rowsOf, setSetting, updateProject, type Project } from '../db.js';
import { readJson } from '../platform/stored.js';
import { stepType } from '../flows/steps.js';
import { raise, settle } from '../people/attention.js';
import { CommandError, define, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { when } from '../platform/lifecycle.js';
import { manage } from '../projects/projectCommands.js';
import { PASS } from '../shapes/pipeline.shared.js';
import { filesAtBranch, filesInFolder, type ProcessFiles } from './processFormat.js';
import { baseAt, baseOf, resolveLayer, type LayerOrigins, type Resolved } from './processLayers.js';
import { git } from '../platform/git.js';
import { stableJson } from '../shapes/stableJson.shared.js';
import { permissionShape, stepShape, type ProcessModel } from './processModel.js';
import { yamlFormat } from './processYaml.js';
import { processOf } from './processOf.js';
import { carriedOut, permissionName, planSteps, refusedShared, shownItems, type PlanItem, type PlanOrigin, type PlanResult } from './processPlan.js';

export const FORMAT = yamlFormat;
const driftSubject = (projectId: string) => `process-file:${projectId}`;

function projectOf(id: string): Project {
  const project = getProject(id);
  if (!project) throw new CommandError('not_found', m().projectMissing);
  return project;
}

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
const refusedAs = <T>(make: () => T): T => { try { return make(); } catch (e) { throw new CommandError('invalid', said(e)); } };

const ORIGIN = 'origin';
const ROOT_DIR = '.';
const ownRemote = (project: Project) => git(project.repo_path, 'remote', 'get-url', ORIGIN).then((url) => url.trim(), () => '');
const filesRef = (files: ProcessFiles) => new Bun.CryptoHasher('sha256').update(stableJson(files)).digest('hex');
const branchRef = (project: Project) => git(project.repo_path, 'rev-parse', project.base_branch).then((ref) => ref.trim(), () => '');

const originsShape = z.object({
  pipelines: z.array(z.string()), agents: z.array(z.string()), permissions: z.array(permissionShape),
  steps: z.array(z.object({ pipeline: z.string(), step: z.string() })), params: z.record(z.string(), z.union([z.string(), z.array(stepShape)])),
});
const sourceShape = z.object({
  base: z.object({ ref: z.string(), files: z.record(z.string(), z.string()) }),
  layer: z.object({ folder: z.string(), ref: z.string(), origins: originsShape }).nullable(),
});
export type ProcessSource = z.infer<typeof sourceShape>;
export const sourceOf = (project: Project): ProcessSource | null => readJson(project.process_source, sourceShape.nullable(), null);

interface Imported { model: ProcessModel; source: ProcessSource | null }
export async function layerAt(project: Project, folder: string): Promise<{ resolved: Resolved; source: ProcessSource }> {
  const files = filesInFolder(folder, FORMAT);
  if (files[FORMAT.main] === undefined) throw new Error(m().processFile.layer.noLayer(folder));
  const read = FORMAT.read(files);
  if (read.kind !== 'layer') throw new Error(m().processFile.layer.layer(m().processFile.layer.notALayer));
  const at = baseAt(read.layer, folder, await ownRemote(project));
  const base = at.kind === 'folder' ? filesInFolder(at.path, FORMAT) : await filesAtBranch(project.repo_path, project.base_branch, FORMAT, at.dir === ROOT_DIR ? '' : at.dir);
  const resolved = resolveLayer(FORMAT.read(base), read.layer);
  const ref = at.kind === 'folder' ? filesRef(base) : await branchRef(project);
  return { resolved, source: { base: { ref, files: base }, layer: resolved.origins ? { folder, ref: filesRef(files), origins: resolved.origins } : null } };
}

function plainImport(files: ProcessFiles, ref: string): Imported {
  const read = FORMAT.read(files);
  const { model } = resolveLayer(read, null);
  const carriesParams = read.kind === 'base' && read.base.params !== undefined;
  return { model, source: carriesParams ? { base: { ref, files }, layer: null } : null };
}

const PLAN_ORIGIN_AREAS: Partial<Record<PlanItem['area'], (origins: LayerOrigins, name: string) => PlanOrigin>> = {
  pipeline: (origins, name) => (origins.pipelines.includes(name) ? 'layer' : origins.steps.some((one) => one.pipeline === name) ? 'both' : 'base'),
  agent: (origins, name) => (origins.agents.includes(name) ? 'layer' : 'base'),
  permission: (origins, name) => (origins.permissions.some((one) => permissionName(one) === name) ? 'layer' : 'base'),
};
const marked = (items: PlanItem[], origins: LayerOrigins | null | undefined): PlanItem[] => (origins ? items.map((one) => ({ ...one, origin: PLAN_ORIGIN_AREAS[one.area]?.(origins, one.name) ?? 'base' })) : items);

export interface Applying { actor: Actor; dry: boolean; also: string[]; lenient: boolean }
export function applyProcess(project: Project, imported: Imported, how: Applying): PlanResult {
  const { steps, unchecked } = planSteps(project, imported.model, how.lenient);
  const items = marked(shownItems(steps), imported.source?.layer?.origins);
  const blocked = how.dry ? undefined : refusedShared(steps, how.also);
  if (blocked) throw new CommandError('conflict', m().processFile.shared(blocked.name, blocked.shared.map((one) => one.name).join(', ')));
  const refused = carriedOut(steps, how.actor, how.dry);
  if (refused && !how.dry) throw new CommandError('invalid', m().processFile.refused(refused.item.name, refused.message));
  if (!how.dry) {
    const named = new Set(imported.model.pipelines.map((flow) => flow.name));
    updateProject(project.id, { process_source: imported.source ? JSON.stringify(imported.source) : '', process_pipelines: JSON.stringify(listPipelines().filter((flow) => named.has(flow.name)).map((flow) => flow.id)) });
    settle(driftSubject(project.id));
  }
  return { items, refused, unchecked };
}

function exported(project: Project): ProcessFiles {
  const flat = processOf(project);
  const source = sourceOf(project);
  if (!source) return FORMAT.write(flat);
  const read = refusedAs(() => FORMAT.read(source.base.files));
  if (read.kind !== 'base') throw new CommandError('invalid', m().processFile.layer.base(m().processFile.layer.baseExtends));
  return FORMAT.write(baseOf(flat, read.base, source.layer?.origins ?? null));
}

export const processExport = define({
  name: 'process_file.export',
  effect: 'read',
  description: `The process of a project as the files kept in its repository under ${FORMAT.dir}: settings, statuses, properties, pipelines, places, rule sets, rules, permission rules and agents. Connections and secrets are named, never written. A project imported with a layer gives only its base: the layer's items and values are never written.`,
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }) => ({ files: exported(projectOf(project_id)) }),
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

const SYNCED = 'process_synced:';
const PROCESS_TABLES = new Set(['projects', 'pipelines', 'agents', 'permission_rules', 'places', 'rule_sets', 'rules']);
const CHANGES_LOOKED_AT = 200;
const onDisk = (project: Project): ProcessFiles => filesInFolder(project.repo_path, FORMAT);
const keepsFile = (project: Project) => !!project.repo_path && onDisk(project)[FORMAT.main] !== undefined;
const syncedRef = (project: Project) => getSetting(`${SYNCED}${project.id}`) ?? '';
const markSynced = (project: Project, files: ProcessFiles) => setSetting(`${SYNCED}${project.id}`, filesRef(files));

function writeFiles(project: Project, files: ProcessFiles): void {
  for (const path of Object.keys(onDisk(project))) rmSync(join(project.repo_path, path), { force: true });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(project.repo_path, path)), { recursive: true });
    writeFileSync(join(project.repo_path, path), text);
  }
  markSynced(project, files);
}

export function keepFileInStep(project: Project): void {
  if (!keepsFile(project)) return;
  const disk = onDisk(project);
  const files = exported(project);
  if (filesRef(files) === filesRef(disk)) { markSynced(project, disk); return; }
  if (filesRef(disk) !== syncedRef(project) && syncedRef(project)) return;
  writeFiles(project, files);
}

when('changeKept', ({ tables }) => {
  if (!tables.some((table) => PROCESS_TABLES.has(table))) return;
  for (const project of listProjects()) {
    try { keepFileInStep(project); } catch (e) { console.error('duckdock process file sync failed:', said(e)); }
  }
});

export const processWrite = define({
  name: 'process_file.write',
  effect: 'write',
  lead: 'ask',
  description: `Write the process of a project into its folder under ${FORMAT.dir}, replacing the process files there, for a person to review and commit. A project imported with a layer writes only its base. Once the file is there, DuckDock keeps it in step: every change of the project's settings, pipelines, agents and permission rules is written into it, unless the file was changed outside since; then process_file.status shows both sides.`,
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }, actor) => {
    manage(actor);
    const project = projectOf(project_id);
    const files = exported(project);
    writeFiles(project, files);
    return { folder: project.repo_path, files: Object.keys(files) };
  },
});

async function fileChangedBy(project: Project): Promise<{ name: string; at: number } | null> {
  const line = await git(project.repo_path, 'log', '-1', '--format=%an%x09%at', '--', FORMAT.dir).catch(() => '');
  const [name, at] = line.trim().split('\t');
  return name && at ? { name, at: Number(at) * MS_PER_SECOND } : null;
}
function settingsChangedBy(): { name: string; at: number; command: string } | null {
  const change = recentChanges(CHANGES_LOOKED_AT).find((one) => rowsOf(one).some((row) => PROCESS_TABLES.has(row.table)));
  return change ? { name: change.by_name, at: change.created, command: change.command } : null;
}
const MS_PER_SECOND = 1000;

export const processStatus = define({
  name: 'process_file.status',
  effect: 'read',
  description: `Whether the project's process file under ${FORMAT.dir} and its settings say the same. kept: the file is in the project folder, so DuckDock keeps it in step. same: the file on disk and the settings agree. file_changed: the file was changed outside DuckDock since it last wrote or read it (by a person, a pull or an agent); settings_changed: the settings changed since then. file_by and settings_by say who changed each last and when. When they differ, process_file.import with folder takes the file, and process_file.write writes the settings.`,
  input: z.object({ project_id: z.string() }),
  run: async ({ project_id }) => {
    const project = projectOf(project_id);
    if (!keepsFile(project)) return { kept: false, path: FORMAT.main, same: true, file_changed: false, settings_changed: false, file_by: null, settings_by: null };
    const disk = filesRef(onDisk(project));
    const now = filesRef(exported(project));
    const synced = syncedRef(project);
    return { kept: true, path: FORMAT.main, same: disk === now, file_changed: disk !== now && disk !== synced, settings_changed: disk !== now && now !== synced, file_by: await fileChangedBy(project), settings_by: settingsChangedBy() };
  },
});

async function importedOf(project: Project, input: { files?: ProcessFiles; folder?: string; layer?: string }): Promise<Imported> {
  if (input.layer) {
    if (input.files || input.folder) throw new CommandError('invalid', m().processFile.layer.layerAlone);
    const folder = input.layer;
    const { resolved, source } = await layerAt(project, folder).catch((e: unknown) => { throw new CommandError('invalid', said(e)); });
    return { model: resolved.model, source };
  }
  if (input.files) return refusedAs(() => plainImport(input.files ?? {}, filesRef(input.files ?? {})));
  if (input.folder) { const files = filesInFolder(input.folder, FORMAT); return refusedAs(() => plainImport(files, filesRef(files))); }
  const files = await filesAtBranch(project.repo_path, project.base_branch, FORMAT);
  const ref = await branchRef(project);
  return refusedAs(() => plainImport(files, ref));
}

export const processImport = define({
  name: 'process_file.import',
  effect: 'write',
  grants: true,
  lead: 'draft',
  description: `Bring the process files into a project through the same commands as the interface, all in one go: every item is checked and saved, and the first refusal leaves everything as it was. files are the files by path; folder is a folder on this machine to read them from; without either the files are read from the base branch. layer is a folder on this machine holding a layer: its extends names the base, and the base and the layer are imported together; the plan marks each item as the base's or the layer's, and the project remembers the layer. dry: only plan and try, change nothing; the plan lists removals and changes that widen what agents may do first, and the projects a shared pipeline or agent also changes. also: the ids of the other projects the person agrees to change.`,
  input: z.object({ project_id: z.string(), files: z.record(z.string(), z.string()).optional(), folder: z.string().optional(), layer: z.string().trim().min(1).optional(), dry: z.boolean().default(false), also: z.array(z.string()).default([]) }),
  run: async (input, actor) => {
    manage(actor);
    const project = projectOf(input.project_id);
    const result = applyProcess(project, await importedOf(project, input), { actor, dry: input.dry, also: input.also, lenient: input.dry });
    if (!input.dry && input.folder && keepsFile(project)) markSynced(project, onDisk(project));
    return result;
  },
});

async function sourcesNow(project: Project, source: ProcessSource | null): Promise<{ imported: Imported | null; same: boolean }> {
  if (source?.layer) {
    const { resolved, source: now } = await layerAt(project, source.layer.folder);
    return { imported: { model: resolved.model, source: now }, same: now.base.ref === source.base.ref && now.layer?.ref === source.layer.ref };
  }
  const files = await filesAtBranch(project.repo_path, project.base_branch, FORMAT);
  if (files[FORMAT.main] === undefined) return { imported: null, same: true };
  const ref = await branchRef(project);
  return { imported: plainImport(files, ref), same: source !== null && source.base.ref === ref };
}

async function driftOf(project: Project): Promise<{ count: number; problem: string }> {
  const source = sourceOf(project);
  try {
    const { imported, same } = await sourcesNow(project, source);
    return !imported || same ? { count: 0, problem: '' } : { count: planSteps(project, imported.model, true).steps.length, problem: '' };
  } catch (e) {
    return { count: 1, problem: source?.layer ? m().processFile.layer.unavailable(source.layer.folder, said(e)) : said(e) };
  }
}

export async function processDrift(projectId: string): Promise<void> {
  const project = getProject(projectId);
  if (!project) return;
  const subject = driftSubject(projectId);
  const { count, problem } = await driftOf(project);
  if (!count) { settle(subject); return; }
  if (openNoticesOf(projectId).some((one) => one.subject === subject)) return;
  raise({ project_id: projectId, subject, kind: 'improvement', title: m().processFile.driftTitle(project.name), text: problem || m().processFile.driftText(count, project.base_branch), people: [] });
}

when('stepFinished', ({ taskId, kind, outcome }) => {
  const task = getTask(taskId);
  if (!task || outcome !== PASS || stepType(kind)?.merges !== true) return;
  void processDrift(task.project_id).catch((e: unknown) => console.error('duckdock process file check failed:', e instanceof Error ? e.message : String(e)));
});

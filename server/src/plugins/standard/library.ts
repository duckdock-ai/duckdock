import { addPluginAgentSource, addRunPartSource } from '../../flows/extensionPoints.js';
import { z } from 'zod';
import { cpSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';
import { getSetting, listPipelines, setSetting } from '../../db.js';
import { DUCKDOCK_HOME } from '../../platform/home.js';
import { announce } from '../../platform/bus.js';
import { CommandError, define } from '../../platform/command.js';
import { git } from '../../platform/gitRun.js';
import { isGitFolderName, isOneName, placeInside } from '../../platform/pathGuard.js';
import { m } from '../../platform/i18n.js';
import { readJson } from '../../platform/stored.js';
import { manage } from '../folder.js';
import { asClaude, contentsOf, findManifest, settingsSchemaOf, within, type Contents, type Dialect } from './formats.js';
import { open, seal } from '../../agents/connections.js';
import { checkedValues } from '../../platform/fieldCheck.js';
import { fieldsOf } from '../../platform/fields.shared.js';
import { runPartsOf, type RunParts } from './runParts.js';
import { namespaced } from '../../agents/adapters/pluginParts.js';
import { describedOf, type Described } from '../described.js';
import { textOf } from '../../platform/jsonish.shared.js';
import { reachOf, type PartReach } from './reach.js';
import { buildNeedOf, type BuildNeed } from './prepare.js';
import { runShell } from '../../platform/shell.js';
import { decide } from '../../flows/permissions.js';
import { gitUrl, readMarketplace, type Entry, type Marketplace } from './marketplace.js';

const HOME = () => join(DUCKDOCK_HOME, 'standard-plugins');
const MARKETS = 'standard_marketplaces';
const INSTALLED = 'standard_plugins';
const SHA_CHARS = 12;
const MAX_SOURCE_CHARS = 500;
const ALL = 'all';
const SAFE = /[^A-Za-z0-9._-]/g;
const REMOTE = /^(https:\/\/|ssh:\/\/|git@|file:\/\/)/;
const OWNER_REPO = /^[\w.-]+\/[\w.-]+$/;

const market = z.object({ name: z.string(), source: z.string(), folder: z.string(), added: z.number() });
const installed = z.object({ id: z.string(), name: z.string(), marketplace: z.string(), version: z.string(), path: z.string(), sha: z.string(), dialect: z.string(), installed: z.number(), projects: z.union([z.literal(ALL), z.array(z.string())]), enabled: z.boolean(), settings: z.record(z.string(), z.unknown()).default({}), secrets: z.string().default('') });
type Market = z.infer<typeof market>;
export type Installed = z.infer<typeof installed>;

const markets = (): Market[] => readJson(getSetting(MARKETS) ?? '[]', z.array(market), []);
const setMarkets = (list: Market[]) => { setSetting(MARKETS, JSON.stringify(list)); announce({ type: 'state' }); };
export const installedPlugins = (): Installed[] => readJson(getSetting(INSTALLED) ?? '[]', z.array(installed), []);
const setInstalled = (list: Installed[]) => { setSetting(INSTALLED, JSON.stringify(list)); announce({ type: 'state' }); };
const safe = (name: string) => name.replace(SAFE, '-');
const unfit = (names: string[]): string | undefined => names.find((name) => !isOneName(safe(name)));
function placeOfNames(base: string, names: string[]): string {
  const place = unfit(names) === undefined ? placeInside(base, names.map(safe).join('/')) : null;
  if (!place) throw new CommandError('invalid', m().standardNameNotAFolder(unfit(names) ?? names.join('/')));
  return place;
}

export function staging(): string {
  mkdirSync(HOME(), { recursive: true });
  return mkdtempSync(join(HOME(), '.staged-'));
}

async function cloned(url: string, ref: string, sha: string): Promise<{ folder: string; sha: string }> {
  const folder = staging();
  try {
    await git(HOME(), 'clone', '--quiet', '--', url, folder);
    if (sha || ref) await git(folder, 'checkout', '--quiet', '--detach', sha || ref);
    return { folder, sha: (await git(folder, 'rev-parse', 'HEAD')).trim() };
  } catch (e) { rmSync(folder, { recursive: true, force: true }); throw new CommandError('invalid', m().standardFetchFailed(url, e instanceof Error ? e.message : String(e))); }
}

function marketOf(name: string): { record: Market; read: Marketplace } {
  const record = markets().find((one) => one.name === name);
  const read = record && readMarketplace(record.folder);
  if (!record || !read) throw new CommandError('not_found', m().marketplaceMissing(name));
  return { record, read };
}

export const marketplaceAdd = define({
  name: 'marketplace.add',
  effect: 'write',
  lead: 'ask',
  grants: true,
  description: 'Add a plugin marketplace in the shared format (.claude-plugin/marketplace.json, .cursor-plugin/marketplace.json, .agents/plugins/marketplace.json, .github/plugin/marketplace.json or .plugin/marketplace.json): an owner/repo on GitHub, a git address, or a folder on this machine. Its plugins can then be looked at and installed.',
  input: z.object({ source: z.string().trim().min(1).max(MAX_SOURCE_CHARS).refine((s) => !s.startsWith('-')) }),
  run: async ({ source }, actor) => {
    manage(actor);
    const local = isAbsolute(source) && existsSync(source);
    if (!local && !REMOTE.test(source) && !OWNER_REPO.test(source)) throw new CommandError('invalid', m().marketplaceSourceUnknown(source));
    const fetched = local ? { folder: source, sha: '' } : await cloned(gitUrl(source), '', '');
    const read = readMarketplace(fetched.folder);
    if (!read?.name) { if (!local) rmSync(fetched.folder, { recursive: true, force: true }); throw new CommandError('invalid', m().marketplaceNotFound(source)); }
    if (markets().some((one) => one.name === read.name)) { if (!local) rmSync(fetched.folder, { recursive: true, force: true }); throw new CommandError('conflict', m().marketplaceTaken(read.name)); }
    const misnamed = local ? undefined : unfit([read.name]);
    if (misnamed !== undefined) { rmSync(fetched.folder, { recursive: true, force: true }); throw new CommandError('invalid', m().standardNameNotAFolder(misnamed)); }
    const folder = local ? source : placeOfNames(join(HOME(), 'marketplaces'), [read.name]);
    if (!local) { mkdirSync(join(HOME(), 'marketplaces'), { recursive: true }); rmSync(folder, { recursive: true, force: true }); renameSync(fetched.folder, folder); }
    setMarkets([...markets(), { name: read.name, source, folder, added: Date.now() }]);
    return { name: read.name, owner: read.owner, plugins: read.entries.length };
  },
});

export const marketplaceList = define({
  name: 'marketplace.list',
  effect: 'read',
  description: 'The plugin marketplaces added to this DuckDock, with where each came from and how many plugins it offers.',
  input: z.object({}),
  run: () => markets().map((one) => { const read = readMarketplace(one.folder); return { name: one.name, source: one.source, owner: read?.owner ?? '', description: read?.description ?? '', plugins: read?.entries.length ?? 0 }; }),
});

export const marketplaceUpdate = define({
  name: 'marketplace.update',
  effect: 'write',
  lead: 'ask',
  description: 'Fetch the latest list of a marketplace that came from git.',
  input: z.object({ name: z.string().min(1) }),
  run: async ({ name }, actor) => {
    manage(actor);
    const { record } = marketOf(name);
    if (REMOTE.test(record.source) || OWNER_REPO.test(record.source)) { await git(record.folder, 'fetch', '--quiet', 'origin'); await git(record.folder, 'reset', '--quiet', '--hard', '@{u}'); }
    announce({ type: 'state' });
    return { name, plugins: readMarketplace(record.folder)?.entries.length ?? 0 };
  },
});

export const marketplaceRemove = define({
  name: 'marketplace.remove',
  effect: 'destructive',
  lead: 'ask',
  description: 'Forget a marketplace. Plugins installed from it stay installed.',
  input: z.object({ name: z.string().min(1) }),
  run: ({ name }, actor) => {
    manage(actor);
    const { record } = marketOf(name);
    if (record.folder.startsWith(HOME())) rmSync(record.folder, { recursive: true, force: true });
    setMarkets(markets().filter((one) => one.name !== name));
    return { removed: name };
  },
});

export const marketplacePlugins = define({
  name: 'marketplace.plugins',
  effect: 'read',
  description: 'The plugins the added marketplaces offer, with their description, version and category and whether each is installed. Filter by marketplace or by words of name and description.',
  input: z.object({ marketplace: z.string().optional(), words: z.string().max(MAX_SOURCE_CHARS).optional() }),
  run: ({ marketplace, words }) => {
    const asked = (words ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const have = new Set(installedPlugins().map((one) => one.id));
    return markets().filter((one) => !marketplace || one.name === marketplace).flatMap((one) => {
      const read = readMarketplace(one.folder);
      return (read?.entries ?? [])
        .filter((entry) => asked.every((word) => `${entry.name} ${entry.description}`.toLowerCase().includes(word)))
        .map((entry) => {
          const own = offerFolderManifest(read, entry);
          return { marketplace: one.name, name: entry.name, description: entry.description || textOf(own?.description), version: entry.version || textOf(own?.version), category: entry.category, installed: have.has(`${entry.name}@${one.name}`), supported: entry.source.kind !== 'unsupported', described: describedOf(entry.manifest, own, { author: read?.owner ?? '' }) };
        });
    });
  },
});

async function fetchedPlugin(read: Marketplace, entry: Entry): Promise<{ folder: string; sha: string; temporary: string | null }> {
  const { source } = entry;
  if (source.kind === 'unsupported') throw new CommandError('invalid', m().standardSourceUnsupported(entry.name, source.type));
  if (source.kind === 'path') {
    const inside = within(read.root, source.path);
    if (!inside || !existsSync(inside)) throw new CommandError('invalid', m().standardPathMissing(entry.name, source.path));
    const sha = await git(read.root, 'rev-parse', 'HEAD').then((out) => out.trim(), () => '');
    return { folder: inside, sha, temporary: null };
  }
  const got = await cloned(source.url, source.ref, source.sha);
  const inside = source.path ? within(got.folder, source.path) : got.folder;
  if (!inside || !existsSync(inside)) { rmSync(got.folder, { recursive: true, force: true }); throw new CommandError('invalid', m().standardPathMissing(entry.name, source.path)); }
  return { folder: inside, sha: got.sha, temporary: got.folder };
}

const entryOf = (read: Marketplace, plugin: string): Entry => {
  const entry = read.entries.find((one) => one.name === plugin);
  if (!entry) throw new CommandError('not_found', m().standardPluginMissing(plugin, read.name));
  return entry;
};

export interface Shown extends Contents { dialect: Dialect; runsCode: boolean; settingsSchema: Record<string, unknown> | null; described: Described; reach: PartReach[]; build: BuildNeed | null }
function shownOf(folder: string, entry: Entry): Shown {
  const found = findManifest(folder);
  const manifest = found.manifest ?? entry.manifest;
  const contents = contentsOf(folder, { dialect: found.dialect, manifest }, entry.name);
  return { ...contents, dialect: found.dialect, described: describedOf(found.manifest, entry.manifest), settingsSchema: settingsSchemaOf({ dialect: found.dialect, manifest }), reach: reachOf(contents), build: buildNeedOf(folder), runsCode: contents.hooks.length > 0 || contents.mcp.some((one) => one.kind === 'stdio') || contents.bin };
}

function offerFolderManifest(read: Marketplace | null, entry: Entry): Record<string, unknown> | null {
  const folder = read && entry.source.kind === 'path' ? within(read.root, entry.source.path) : null;
  return folder && existsSync(folder) ? findManifest(folder).manifest : null;
}

export function standardImageFolder(kind: 'standard' | 'market', id: string): string | null {
  if (kind === 'standard') return installedPlugins().find((one) => one.id === id)?.path ?? null;
  const at = id.lastIndexOf('@');
  const market = markets().find((one) => one.name === id.slice(at + 1));
  const read = market ? readMarketplace(market.folder) : null;
  const entry = read?.entries.find((one) => one.name === id.slice(0, at));
  return read && entry?.source.kind === 'path' ? within(read.root, entry.source.path) : null;
}

export const standardInspect = define({
  name: 'standard.inspect',
  effect: 'read',
  description: 'Look at a plugin of a marketplace before installing it: its skills, commands, agents, hooks with the commands they run, MCP servers, programs in bin/, the parts DuckDock does not load, and whether it runs code on this machine.',
  input: z.object({ marketplace: z.string().min(1), plugin: z.string().min(1) }),
  run: async ({ marketplace, plugin }) => {
    const { read } = marketOf(marketplace);
    const entry = entryOf(read, plugin);
    const got = await fetchedPlugin(read, entry);
    try { return shownOf(got.folder, entry); } finally { if (got.temporary) rmSync(got.temporary, { recursive: true, force: true }); }
  },
});

export function materialized(folder: string, entry: Entry, marketplace: string, sha: string): Shown & { id: string; version: string } {
  const id = `${entry.name}@${marketplace}`;
  if (installedPlugins().some((one) => one.id === id)) throw new CommandError('conflict', m().standardInstalled(id));
  const shown = shownOf(folder, entry);
  const version = shown.version || entry.version || sha.slice(0, SHA_CHARS) || 'local';
  const path = placeOfNames(join(HOME(), 'cache'), [marketplace, entry.name, version]);
  rmSync(path, { recursive: true, force: true });
  mkdirSync(path, { recursive: true });
  cpSync(folder, path, { recursive: true, filter: (from) => !isGitFolderName(basename(from)) });
  const found = findManifest(path);
  if (found.dialect === 'bare') { mkdirSync(join(path, '.claude-plugin'), { recursive: true }); writeFileSync(join(path, '.claude-plugin', 'plugin.json'), JSON.stringify({ ...entry.manifest, name: entry.name }, null, 2)); }
  else asClaude(path, found, shown);
  setInstalled([...installedPlugins(), { id, name: shown.name, marketplace, version, path, sha, dialect: shown.dialect, installed: Date.now(), projects: [], enabled: false, settings: {}, secrets: '' }]);
  return { ...shown, id, version };
}

export const standardInstall = define({
  name: 'standard.install',
  effect: 'write',
  lead: 'ask',
  grants: true,
  description: 'Install a plugin of a marketplace (Claude Code, Cursor, Codex, Copilot CLI, Antigravity or Agent Plugins format) into the DuckDock library. It stays off until it is turned on for a project or for all. A plugin in another format is brought to the Claude Code layout, so Claude agents load it as it is.',
  input: z.object({ marketplace: z.string().min(1), plugin: z.string().min(1) }),
  run: async ({ marketplace, plugin }, actor) => {
    manage(actor);
    const { read } = marketOf(marketplace);
    const entry = entryOf(read, plugin);
    const got = await fetchedPlugin(read, entry);
    try {
      return materialized(got.folder, entry, read.name, got.sha);
    } finally { if (got.temporary) rmSync(got.temporary, { recursive: true, force: true }); }
  },
});

export const standardList = define({
  name: 'standard.list',
  effect: 'read',
  description: 'Plugins installed from marketplaces, with their version, format, what they hold and where they are on: off, on for all projects, or on for the listed projects.',
  input: z.object({}),
  run: () => installedPlugins().map(({ secrets, ...one }) => {
    const shown = existsSync(one.path) ? shownOf(one.path, placeholderEntry(one)) : null;
    const filled = { ...one.settings, ...secretsOf(secrets) };
    const missing = shown?.settingsSchema ? fieldsOf(shown.settingsSchema, 'en').filter((field) => field.required && (filled[field.id] === undefined || filled[field.id] === '')).map((field) => field.id) : [];
    return { ...one, ...(shown ?? {}), secretsSet: Object.keys(secretsOf(secrets)), missing, agentsBlocked: shown?.agents.length && one.enabled ? stepsWithoutSubagents() : [] };
  }),
});

const stepsWithoutSubagents = (): { pipeline: string; step: string }[] => listPipelines().flatMap((pipeline) => pipeline.stages.filter((stage) => stage.limits?.subagents === 0).map((stage) => ({ pipeline: pipeline.name, step: stage.name })));

function installedOne(id: string): Installed {
  const one = installedPlugins().find((p) => p.id === id);
  if (!one) throw new CommandError('not_found', m().standardMissing(id));
  return one;
}

export const placeholderEntry = (one: Pick<Installed, 'name' | 'version'>): Entry => ({ name: one.name, description: '', version: one.version, category: '', source: { kind: 'path', path: '.' }, strict: true, manifest: {} });
const secretsOf = (sealed: string): Record<string, unknown> => (sealed ? readJson(open(sealed), z.record(z.string(), z.unknown()), {}) : {});

export const standardConfigure = define({
  name: 'standard.configure',
  effect: 'write',
  lead: 'ask',
  description: "Set the settings a plugin asks for (its userConfig or variables): field id to value. Secret fields are kept encrypted and never shown again; leave a secret out to keep the one stored.",
  input: z.object({ id: z.string().min(1), values: z.record(z.string(), z.unknown()) }),
  run: ({ id, values }, actor) => {
    manage(actor);
    const one = installedOne(id);
    const schema = shownOf(one.path, placeholderEntry(one)).settingsSchema;
    if (!schema) throw new CommandError('invalid', m().standardNoSettings(id));
    const kept = secretsOf(one.secrets);
    const merged = checkedValues(schema, { ...kept, ...one.settings, ...values });
    const secretIds = new Set(fieldsOf(schema, 'en').filter((field) => field.kind === 'secret').map((field) => field.id));
    const settings = Object.fromEntries(Object.entries(merged).filter(([key]) => !secretIds.has(key)));
    const secrets = Object.fromEntries(Object.entries(merged).filter(([key]) => secretIds.has(key)));
    changed(id, (p) => ({ ...p, settings, secrets: Object.keys(secrets).length ? seal(JSON.stringify(secrets)) : '' }));
    return { id, set: Object.keys(merged) };
  },
});

const changed = (id: string, change: (one: Installed) => Installed) => {
  if (!installedPlugins().some((one) => one.id === id)) throw new CommandError('not_found', m().standardMissing(id));
  setInstalled(installedPlugins().map((one) => (one.id === id ? change(one) : one)));
  return installedPlugins().find((one) => one.id === id);
};

const turned = (name: string, description: string, change: (one: Installed, projectId: string | undefined) => Installed, grants?: true) => define({
  name, effect: 'write', lead: 'ask', ...(grants ? { grants } : {}), description,
  input: z.object({ id: z.string().min(1), project_id: z.string().optional() }),
  run: ({ id, project_id }, actor) => { manage(actor); return changed(id, (one) => change(one, project_id)); },
});

export const standardEnable = turned('standard.enable', 'Turn an installed plugin on for one project (project_id) or for all projects (no project_id). Agents of those projects that run on Claude then load its skills, commands, agents, hooks and MCP servers.',
  (one, projectId) => ({ ...one, enabled: true, projects: projectId ? [...new Set([...(one.projects === ALL ? [] : one.projects), projectId])] : ALL }), true);

export const standardDisable = turned('standard.disable', 'Turn an installed plugin off for one project (project_id) or everywhere (no project_id).', (one, projectId) => {
  const left = projectId && one.projects !== ALL ? one.projects.filter((p) => p !== projectId) : [];
  return { ...one, projects: left, enabled: left.length > 0 };
});

const PREPARE_STEP_MS = 600_000;
const PREPARE_OUTPUT_CHARS = 20_000;
const NO_SCOPE = { project: '', person: '', step: '', agent: '', task: '', session: '' };

export const standardPrepare = define({
  name: 'standard.prepare',
  effect: 'write',
  lead: 'ask',
  description: "Run a plugin's own install and build in its folder when it needs them (node_modules or its build output missing, as standard.list says under build): the package manager's install, then its build. It runs the plugin's code and reaches the network, so it runs only after the person agrees. The permission rules for commands apply; the answer has each command with its output.",
  input: z.object({ id: z.string().min(1), project_id: z.string().optional() }),
  run: async ({ id, project_id }, actor) => {
    manage(actor);
    const one = installedOne(id);
    const need = buildNeedOf(one.path);
    if (!need) return { id, ok: true, steps: [] };
    const refused = need.steps.find((step) => decide({ kind: 'command', subject: step, where: { folder: one.path, boxed: false }, scoped: { ...NO_SCOPE, project: project_id ?? '' } }).effect === 'deny');
    if (refused) throw new CommandError('forbidden', m().standardPrepareDenied(refused));
    const steps: { command: string; ok: boolean; output: string }[] = [];
    for (const command of need.steps) {
      const ran = await runShell(command, { cwd: one.path, timeoutMs: PREPARE_STEP_MS, tail: PREPARE_OUTPUT_CHARS });
      steps.push({ command, ...ran });
      if (!ran.ok) break;
    }
    announce({ type: 'state' });
    return { id, ok: steps.every((step) => step.ok) && buildNeedOf(one.path) === null, steps };
  },
});

export const standardRemove = define({
  name: 'standard.remove',
  effect: 'destructive',
  lead: 'ask',
  description: 'Remove an installed plugin from the library and from every project.',
  input: z.object({ id: z.string().min(1) }),
  run: ({ id }, actor) => {
    manage(actor);
    const one = installedOne(id);
    if (one.path.startsWith(HOME())) rmSync(one.path, { recursive: true, force: true });
    setInstalled(installedPlugins().filter((p) => p.id !== id));
    return { removed: id };
  },
});

const enabledFor = (projectId: string, trying: string[] = []): Installed[] => installedPlugins().filter((one) => (trying.includes(one.id) || (one.enabled && (one.projects === ALL || one.projects.includes(projectId)))) && existsSync(one.path));
export const enabledPluginPaths = (projectId: string, trying: string[] = []): string[] => enabledFor(projectId, trying).map((one) => one.path);
const LOCAL_PLUGIN = 'inline';
export function pluginRunParts(projectId: string, trying: string[] = []): RunParts {
  const parts = enabledFor(projectId, trying).map((one) => runPartsOf(one.path, placeOfNames(join(HOME(), 'data'), [one.id]), { ...one.settings, ...secretsOf(one.secrets) }));
  return { skills: parts.flatMap((part) => part.skills), commands: parts.flatMap((part) => part.commands), agents: parts.flatMap((part) => part.agents), hooks: parts.flatMap((part) => part.hooks), mcp: Object.assign({}, ...parts.map((part) => part.mcp)) };
}

export function pluginConfigsFor(projectId: string, trying: string[] = []): Record<string, { options: Record<string, unknown> }> {
  return Object.fromEntries(enabledFor(projectId, trying).filter((one) => Object.keys(one.settings).length || one.secrets).map((one) => [`${one.name}@${LOCAL_PLUGIN}`, { options: { ...one.settings, ...secretsOf(one.secrets) } }]));
}

const pluginAgentNames = (projectId: string): string[] => pluginRunParts(projectId).agents.map(namespaced);
addPluginAgentSource(pluginAgentNames);
addRunPartSource((projectId) => ({ plugins: enabledPluginPaths(projectId), pluginConfigs: pluginConfigsFor(projectId), pluginParts: pluginRunParts(projectId) }));

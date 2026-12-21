import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { getSetting, setSetting } from '../db.js';
import { CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { isGitFolderName } from '../platform/pathGuard.js';
import { readJson } from '../platform/stored.js';
import { runProgram } from '../platform/shell.js';
import { drop, pluginNamed } from './host.js';
import { dataWithoutPlugin, forgetPluginData } from './pluginData.js';
import { described, enabled, found, load, loadPlugins, manage, MANIFEST, named, pluginsDir, replace, setEnabled, shownOne, type Manifest } from './folder.js';

const SOURCES = 'plugins_sources';
const GIT_WITHIN_MS = 120_000;
const INSTALL_WITHIN_MS = 300_000;
const OUTPUT_TAIL = 2000;
const MAX_SOURCE_CHARS = 500;
const MAX_REF_CHARS = 200;
const FULL_SHA = /^[0-9a-f]{40}$/;
const REMOTE = /^(https:\/\/|ssh:\/\/|git@|file:\/\/)/;
const DEPENDENCIES = 'node_modules';

const source = z.object({ from: z.string(), ref: z.string(), sha: z.string(), linked: z.boolean() });
type Source = z.infer<typeof source>;
const sources = (): Record<string, Source> => readJson(getSetting(SOURCES) ?? '{}', z.record(z.string(), source), {});
const setSource = (id: string, one: Source | null) => {
  const { [id]: _, ...rest } = sources();
  setSetting(SOURCES, JSON.stringify(one ? { ...rest, [id]: one } : rest));
};
export const pluginSources = () => sources();

const git = async (cwd: string, ...args: string[]): Promise<string> => {
  const done = await runProgram('git', args, { cwd, timeoutMs: GIT_WITHIN_MS, tail: OUTPUT_TAIL, env: { GIT_TERMINAL_PROMPT: '0' } });
  if (!done.ok) throw new CommandError('invalid', m().pluginGitFailed(args[0] ?? '', done.output));
  return done.output;
};

async function dependencies(folder: string): Promise<void> {
  if (!existsSync(join(folder, 'package.json'))) return;
  const done = await runProgram(process.execPath, ['install', '--ignore-scripts', '--production'], { cwd: folder, timeoutMs: INSTALL_WITHIN_MS, tail: OUTPUT_TAIL });
  if (!done.ok) throw new CommandError('invalid', m().pluginDependenciesFailed(done.output));
}

function manifestIn(folder: string): Manifest {
  if (!existsSync(join(folder, MANIFEST))) throw new CommandError('invalid', m().pluginNoManifest);
  const read = described(folder, null);
  if (!read.manifest) throw new CommandError('invalid', read.problem);
  return read.manifest;
}

const placeOf = (id: string) => join(pluginsDir(), id);
const free = (id: string) => { if (existsSync(placeOf(id)) || (pluginNamed(id) !== undefined && pluginNamed(id)?.source !== 'folder')) throw new CommandError('conflict', m().pluginInstalled(id)); };

async function fromFolder(from: string, linked: boolean): Promise<string> {
  if (!isAbsolute(from) || !existsSync(from) || !lstatSync(from).isDirectory()) throw new CommandError('invalid', m().pluginSourceUnknown(from));
  const { id } = manifestIn(from);
  free(id);
  mkdirSync(pluginsDir(), { recursive: true });
  if (linked) symlinkSync(from, placeOf(id));
  else {
    cpSync(from, placeOf(id), { recursive: true, filter: (path) => basename(path) !== DEPENDENCIES && !isGitFolderName(basename(path)) });
    await dependencies(placeOf(id));
  }
  setSource(id, { from, ref: '', sha: '', linked });
  return id;
}

async function fromRemote(from: string, ref: string): Promise<string> {
  mkdirSync(pluginsDir(), { recursive: true });
  const staged = mkdtempSync(join(pluginsDir(), '.staged-'));
  try {
    await git(pluginsDir(), 'clone', '--quiet', '--', from, staged);
    if (ref) await git(staged, 'checkout', '--quiet', '--detach', ref);
    const { id } = manifestIn(staged);
    free(id);
    await dependencies(staged);
    const sha = await git(staged, 'rev-parse', 'HEAD');
    renameSync(staged, placeOf(id));
    setSource(id, { from, ref, sha, linked: false });
    return id;
  } finally {
    rmSync(staged, { recursive: true, force: true });
  }
}

export const pluginInstall = define({
  name: 'plugin.install',
  effect: 'write',
  lead: 'ask',
  grants: true,
  description: 'Put a plugin into the plugins folder from a folder on this machine or from a git address, optionally at a branch, tag or commit. A full commit id pins it. The plugin stays off until it is turned on.',
  input: z.object({ source: z.string().min(1).max(MAX_SOURCE_CHARS).refine((s) => !s.startsWith('-')), ref: z.string().max(MAX_REF_CHARS).refine((s) => !s.startsWith('-')).default(''), link: z.boolean().default(false) }),
  run: async ({ source: from, ref, link }, actor) => {
    manage(actor);
    const id = REMOTE.test(from) ? await fromRemote(from, ref) : await fromFolder(from, link);
    await loadPlugins();
    return shownOne(id);
  },
});

export async function reloaded(id: string) {
  const one = found().find((f) => f.folder === placeOf(id));
  if (!one?.manifest) throw new CommandError('invalid', one?.problem ?? m().pluginMissing(id));
  return replace(one.folder, one.manifest);
}

export const pluginReload = define({
  name: 'plugin.reload',
  effect: 'write',
  lead: 'ask',
  description: 'Read a plugin that is on again from its folder, after its code or manifest changed.',
  input: named,
  run: async ({ id }, actor) => {
    manage(actor);
    if (shownOne(id).state !== 'on') throw new CommandError('invalid', m().pluginNotOn(id));
    await reloaded(id);
    return shownOne(id);
  },
});

export const pluginUpdate = define({
  name: 'plugin.update',
  effect: 'write',
  lead: 'ask',
  description: 'Bring a plugin installed from a git address to the newest commit of its branch, or to the given branch, tag or commit. A plugin pinned to a commit moves only when a new one is named. If the new version does not load, the previous one comes back.',
  input: named.extend({ ref: z.string().max(MAX_REF_CHARS).refine((s) => !s.startsWith('-')).default('') }),
  run: async ({ id, ref }, actor) => {
    manage(actor);
    const from = sources()[id];
    const folder = placeOf(id);
    if (!from || !from.sha || !existsSync(folder)) throw new CommandError('invalid', m().pluginNotFromGit(id));
    const target = ref || from.ref;
    if (FULL_SHA.test(target) && !ref) throw new CommandError('conflict', m().pluginPinned(id, target));
    const wasOn = shownOne(id).state === 'on';
    await git(folder, 'fetch', '--quiet', '--tags', 'origin');
    await git(folder, 'checkout', '--quiet', '--detach', target ? await resolved(folder, target) : 'origin/HEAD');
    const sha = await git(folder, 'rev-parse', 'HEAD');
    await dependencies(folder);
    const now = wasOn ? await reloaded(id) : null;
    if (now && now.state !== 'on') {
      await git(folder, 'checkout', '--quiet', '--detach', from.sha);
      await dependencies(folder);
      await reloaded(id);
      throw new CommandError('invalid', m().pluginUpdateRolledBack(id, now.error));
    }
    setSource(id, { ...from, ref: target, sha });
    await loadPlugins();
    return { ...shownOne(id), from: from.sha, to: sha };
  },
});

async function resolved(folder: string, ref: string): Promise<string> {
  const remote = await runProgram('git', ['rev-parse', '--verify', '--quiet', `origin/${ref}`], { cwd: folder, timeoutMs: GIT_WITHIN_MS, tail: OUTPUT_TAIL });
  return remote.ok ? `origin/${ref}` : ref;
}

export const pluginRemove = define({
  name: 'plugin.remove',
  effect: 'destructive',
  description: 'Turn a plugin off and delete it from the plugins folder. A linked plugin loses only the link; its own folder stays. Ask the person first whether its data goes too: with_data true deletes its own database, its stored state, its values on tasks and its settings; false keeps them for a reinstall, and plugin.list then shows them as data without a plugin.',
  input: named.extend({ with_data: z.boolean() }),
  run: ({ id, with_data }, actor) => {
    manage(actor);
    if (shownOne(id).source !== 'folder') throw new CommandError('invalid', m().pluginBuiltIn(id));
    drop(id);
    setEnabled(enabled().filter((x) => x !== id));
    rmSync(placeOf(id), { recursive: true, force: true });
    setSource(id, null);
    const data = with_data ? forgetPluginData(id) : null;
    return { id, removed: true, data_removed: data };
  },
});

export const pluginCheck = define({
  name: 'plugin.check',
  effect: 'read',
  description: 'Try a plugin folder without installing it: read its manifest, load it and say what it would add or why it fails.',
  input: z.object({ path: z.string().min(1).max(MAX_SOURCE_CHARS) }),
  run: async ({ path }, actor) => {
    manage(actor);
    if (!isAbsolute(path) || !existsSync(path)) throw new CommandError('invalid', m().pluginSourceUnknown(path));
    const described = manifestIn(path);
    if (pluginNamed(described.id)?.state === 'on') throw new CommandError('conflict', m().pluginInstalled(described.id));
    const tried = { ...(await load(path, described)) };
    drop(described.id);
    await loadPlugins();
    return { id: tried.id, name: tried.name, version: tried.version, ok: tried.state === 'on', error: tried.error, steps: tried.steps, commands: tried.commands };
  },
});

export const pluginForgetData = define({
  name: 'plugin.forget_data',
  effect: 'destructive',
  description: 'Delete the data a removed plugin left behind: its own database, its stored state, its values on tasks and its settings. Only for a plugin that is no longer installed, as plugin.list shows under data without a plugin.',
  input: named,
  run: ({ id }, actor) => {
    manage(actor);
    if (pluginNamed(id) || existsSync(placeOf(id))) throw new CommandError('conflict', m().pluginDataInUse(id));
    if (!dataWithoutPlugin([]).some((one) => one.id === id)) throw new CommandError('not_found', m().pluginNoData(id));
    return { id, forgotten: forgetPluginData(id) };
  },
});

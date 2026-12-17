import { announce } from '../platform/bus.js';
import { isPart, partAbout, partUi, turnPart } from './parts.js';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { z } from 'zod';
import { describedOf, type Described } from './described.js';
import { getSetting, listServiceConnections, setSetting } from '../db.js';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { CommandError, define, mayManage, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { listOf, parseJson, readJson } from '../platform/stored.js';
import { drop, mount, noParts, note, pluginNamed, plugins, unmount, type Mounted } from './host.js';
import { PLUGIN_API, type Plugin } from './plugin.js';
import { pluginLog } from './log.js';
import { dataWithoutPlugin } from './pluginData.js';

export const MANIFEST = 'plugin.json';
const ENABLED = 'plugins_enabled';
const MAX_NAME_CHARS = 80;
const MAX_ABOUT_CHARS = 400;
const MAX_VERSION_CHARS = 40;
const MAX_ICON_CHARS = 40;
const MAX_TAG_CHARS = 12;
export const UI_FOLDER = 'ui';
export const pluginId = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/);
const VIEW_NAME = /^[a-z][a-z0-9.-]{1,63}$/;
const SLOT_NAME = /^[a-z][a-z0-9:.-]{1,63}$/;
const POSITION = /^(end|(after|before):[a-z][a-z0-9.-]*)$/;
const MAX_SLOTS = 40;
const uiTab = z.object({
  view: z.string().regex(VIEW_NAME),
  title: z.object({ en: z.string().min(1).max(MAX_NAME_CHARS), ru: z.string().min(1).max(MAX_NAME_CHARS).optional() }),
  tag: z.object({ en: z.string().min(1).max(MAX_TAG_CHARS), ru: z.string().min(1).max(MAX_TAG_CHARS).optional() }).optional(),
  icon: z.string().max(MAX_ICON_CHARS).optional(),
  position: z.string().regex(POSITION).default('end'),
  override: z.string().regex(VIEW_NAME).optional(),
  hidden: z.boolean().default(false),
});
const MAX_REQUIRED = 20;
export const manifest = z.object({
  id: pluginId,
  name: z.string().min(1).max(MAX_NAME_CHARS),
  version: z.string().max(MAX_VERSION_CHARS).default(''),
  description: z.string().max(MAX_ABOUT_CHARS).default(''),
  api: z.number().int(),
  entry: z.string().min(1).default('index.ts'),
  ui: z.object({ entry: z.string().min(1).default('ui/index.js'), css: z.string().min(1).optional(), tab: uiTab.optional(), slots: z.array(z.string().regex(SLOT_NAME)).max(MAX_SLOTS).default([]) }).optional(),
  requires: z.object({ plugins: z.array(pluginId).max(MAX_REQUIRED).default([]), services: z.array(z.string().min(1)).max(MAX_REQUIRED).default([]) }).default({ plugins: [], services: [] }),
  author: z.union([z.string(), z.object({ name: z.string() }).loose()]).optional(),
  homepage: z.string().optional(),
  repository: z.union([z.string(), z.object({ url: z.string() }).loose()]).optional(),
  license: z.string().optional(),
  keywords: z.array(z.string()).optional(),
  logo: z.string().optional(),
});
export type Manifest = z.infer<typeof manifest>;
const entry = z.object({ id: z.string(), register: z.custom<Plugin['register']>((v) => typeof v === 'function') });

export const pluginsDir = () => join(DUCKDOCK_HOME, 'plugins');
export const enabled = (): string[] => readJson(getSetting(ENABLED) ?? '[]', listOf(z.string()), []);
export const setEnabled = (ids: string[]) => setSetting(ENABLED, JSON.stringify(ids));
const about = new Map<string, { about: string; folder: string; ui: Manifest['ui']; requires: Manifest['requires']; described: Described }>();

export interface Found { folder: string; manifest: Manifest | null; problem: string }
const brokenBecause = (e: unknown): string => (e instanceof z.ZodError ? e.issues.map((i) => `${i.path.join('.') || MANIFEST} ${i.message}`).join('; ') : e instanceof Error ? e.message : String(e));
export function described(folder: string, named: string | null): Found {
  let read: Manifest;
  try { read = parseJson(readFileSync(join(folder, MANIFEST), 'utf8'), manifest); } catch (e) { return { folder, manifest: null, problem: m().pluginManifestBroken(brokenBecause(e)) }; }
  if (named !== null && read.id !== named) return { folder, manifest: null, problem: m().pluginFolderName(read.id, named) };
  const view = read.ui?.tab?.view;
  if (view && view !== read.id && !view.startsWith(`${read.id}.`)) return { folder, manifest: null, problem: m().pluginViewNotOwned(view, read.id) };
  return { folder, manifest: read, problem: '' };
}
export function found(): Found[] {
  const dir = pluginsDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).filter((d) => !d.name.startsWith('.') && existsSync(join(dir, d.name, MANIFEST))).map((d) => described(join(dir, d.name), d.name));
}

const record = (id: string, name: string, version: string, state: Mounted['state'], error: string): Mounted => ({ id, name, version, source: 'folder', state, error, ...noParts() });

let loads = 0;
type Imported = { register: Plugin['register'] } | { error: string };
async function imported(folder: string, described: Manifest): Promise<Imported> {
  if (described.api !== PLUGIN_API) return { error: m().pluginApiDiffers(described.api, PLUGIN_API) };
  const file = resolve(folder, described.entry);
  if (!file.startsWith(folder + sep) || !existsSync(file)) return { error: m().pluginEntryMissing(described.entry) };
  try {
    loads += 1;
    const loaded: unknown = await import(`${file}?load=${loads}`);
    const made = entry.safeParse(z.object({ default: z.unknown() }).parse(loaded).default);
    if (!made.success || made.data.id !== described.id) return { error: m().pluginEntryWrong(described.id) };
    return { register: made.data.register };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

function mounted(described: Manifest, got: Imported): Mounted {
  if ('register' in got) return mount({ id: described.id, name: described.name, version: described.version, register: got.register }, 'folder');
  const failed = record(described.id, described.name, described.version, 'failed', got.error);
  note(failed);
  return failed;
}

export const load = async (folder: string, described: Manifest): Promise<Mounted> => mounted(described, await imported(folder, described));

export async function replace(folder: string, described: Manifest): Promise<Mounted> {
  const got = await imported(folder, described);
  unmount(described.id);
  return mounted(described, got);
}

export async function loadPlugins(): Promise<void> {
  const on = enabled();
  const here = found();
  for (const gone of plugins().filter((p) => p.source === 'folder' && !here.some((one) => (one.manifest?.id ?? one.folder.slice(pluginsDir().length + 1)) === p.id))) drop(gone.id);
  for (const one of here) {
    const id = one.manifest?.id ?? one.folder.slice(pluginsDir().length + 1);
    about.set(id, { about: one.manifest?.description ?? '', folder: one.folder, ui: one.manifest?.ui, requires: one.manifest?.requires ?? { plugins: [], services: [] }, described: describedOf(one.manifest ?? null) });
    if (pluginNamed(id)?.state === 'on') continue;
    if (!one.manifest) note(record(id, id, '', 'failed', one.problem));
    else if (on.includes(id)) await load(one.folder, one.manifest);
    else note(record(id, one.manifest.name, one.manifest.version, 'off', ''));
  }
}

const uiPath = (id: string, file: string) => `/api/plugins/${id}/${file}`;
const stamped = (folder: string, id: string, file: string) => { const at = join(folder, file); return `${uiPath(id, file)}?v=${existsSync(at) ? Math.round(statSync(at).mtimeMs) : 0}`; };
function shownUi(p: Mounted) {
  const ui = about.get(p.id)?.ui;
  if (!ui || p.state !== 'on') return null;
  const folder = about.get(p.id)?.folder ?? '';
  return { entry: stamped(folder, p.id, ui.entry), ...(ui.css ? { css: stamped(folder, p.id, ui.css) } : {}), ...(ui.tab ? { tab: ui.tab } : {}), slots: ui.slots };
}
function needsOf(id: string): { kind: 'plugin' | 'connection'; id: string; met: boolean }[] {
  const requires = about.get(id)?.requires;
  if (!requires) return [];
  const connected = new Set(listServiceConnections().map((one) => one.service));
  return [...requires.plugins.map((one) => ({ kind: 'plugin' as const, id: one, met: pluginNamed(one)?.state === 'on' })), ...requires.services.map((one) => ({ kind: 'connection' as const, id: one, met: connected.has(one) }))];
}

export const shownPlugins = () => plugins().map((p) => ({ ...p, described: about.get(p.id)?.described ?? describedOf(), about: about.get(p.id)?.about ?? partAbout(p.id), folder: about.get(p.id)?.folder ?? '', log: pluginLog(p.id), ui: shownUi(p) ?? partUi(p.id), needs: needsOf(p.id) }));

export const pluginFolder = (id: string): string | null => about.get(id)?.folder ?? null;

export function pluginUiFile(id: string, file: string): string | null {
  const known = about.get(id);
  if (!known?.ui || pluginNamed(id)?.state !== 'on') return null;
  const root = resolve(known.folder, UI_FOLDER);
  const wanted = resolve(known.folder, file);
  return wanted.startsWith(root + sep) && existsSync(wanted) ? wanted : null;
}

export const manage = (actor: Actor) => { if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage); };
export const named = z.object({ id: z.string().min(1).max(MAX_NAME_CHARS) });
export const shownOne = (id: string) => { const one = shownPlugins().find((p) => p.id === id); if (!one) throw new CommandError('not_found', m().pluginMissing(id)); return one; };

const told = (id: string) => { announce({ type: 'state' }); return shownOne(id); };

export const pluginList = define({
  name: 'plugin.list',
  effect: 'read',
  description: 'Plugins of this DuckDock: the built-in ones and those in the plugins folder, with their state and what each adds. Also data without a plugin: what removed plugins left behind (their own database, stored state, values on tasks, settings), which plugin.forget_data deletes.',
  input: z.object({}),
  run: async () => {
    await loadPlugins();
    const shown = shownPlugins();
    return { plugins: shown, data_without_plugin: dataWithoutPlugin(shown.map((p) => p.id)) };
  },
});

export const pluginEnable = define({
  name: 'plugin.enable',
  effect: 'write',
  lead: 'ask',
  grants: true,
  description: 'Turn on a plugin from the plugins folder. Its code then runs inside the DuckDock server with everything the server can reach.',
  input: named,
  run: async ({ id }, actor) => {
    manage(actor);
    if (isPart(id)) { turnPart(id, true); return told(id); }
    const one = found().find((f) => f.manifest?.id === id);
    if (!one?.manifest) throw new CommandError('not_found', m().pluginMissing(id));
    const absent = one.manifest.requires.plugins.filter((other) => pluginNamed(other)?.state !== 'on');
    if (absent.length) throw new CommandError('conflict', m().pluginNeedsPlugins(id, absent.join(', ')));
    if (pluginNamed(id)?.state !== 'on') await load(one.folder, one.manifest);
    const now = shownOne(id);
    if (now.state === 'on') setEnabled([...new Set([...enabled(), id])]);
    return told(id);
  },
});

export const pluginDisable = define({
  name: 'plugin.disable',
  effect: 'write',
  lead: 'ask',
  description: 'Turn off a plugin from the plugins folder: its step types and commands go away at once.',
  input: named,
  run: ({ id }, actor) => {
    manage(actor);
    if (shownOne(id).source === 'core') throw new CommandError('invalid', m().pluginBuiltIn(id));
    if (isPart(id)) { turnPart(id, false); return told(id); }
    unmount(id);
    setEnabled(enabled().filter((x) => x !== id));
    return told(id);
  },
});

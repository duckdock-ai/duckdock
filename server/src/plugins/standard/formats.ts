import { isNode, textOf, type JsonNode } from '../../platform/jsonish.shared.js';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, relative, resolve, sep } from 'node:path';
import { jsonNode, readJson } from '../../platform/stored.js';

export const DIALECTS = ['agent-plugins', 'claude', 'cursor', 'codex', 'bare'] as const;
export type Dialect = (typeof DIALECTS)[number];
type Node = JsonNode;
export interface Found { dialect: Dialect; manifest: Node | null }
export interface Named { name: string; description: string }
export interface McpServer { name: string; kind: 'stdio' | 'http' | 'sse' | 'ws'; target: string }
export interface HookLine { event: string; command: string }
export interface Contents {
  name: string; version: string; description: string;
  skills: Named[]; commands: Named[]; agents: Named[]; hooks: HookLine[]; mcp: McpServer[];
  bin: boolean; skipped: string[];
}

const AP_SCHEMA = 'agent-plugins';
const MANIFESTS: [Dialect, string][] = [['claude', '.claude-plugin/plugin.json'], ['cursor', '.cursor-plugin/plugin.json'], ['codex', '.codex-plugin/plugin.json']];
const COMMAND_EXTENSIONS: Record<Dialect, string[]> = { claude: ['.md'], codex: ['.md'], 'agent-plugins': ['.md'], bare: ['.md'], cursor: ['.md', '.mdc', '.markdown', '.txt'] };
const SKIPPED_PARTS: [string, string][] = [['rules', 'rules/*.mdc'], ['output-styles', 'output styles'], ['themes', 'themes'], ['monitors', 'monitors'], ['workflows', 'workflows'], ['.lsp.json', 'LSP servers']];
const MAX_TEXT_BYTES = 262_144;
const CURSOR_HOOKS = 'Cursor hooks';
const FRONT = /^---\r?\n([\s\S]*?)\r?\n---/;

const text = textOf;
const isFile = (path: string) => existsSync(path) && statSync(path).isFile();
const isDir = (path: string) => existsSync(path) && statSync(path).isDirectory();

function readJsonFile(path: string): Node | null {
  if (!isFile(path) || statSync(path).size > MAX_TEXT_BYTES) return null;
  return readJson(readFileSync(path, 'utf8'), jsonNode) ?? null;
}

export function within(root: string, path: string): string | null {
  const full = resolve(root, path);
  return full === resolve(root) || full.startsWith(resolve(root) + sep) ? full : null;
}

export function findManifest(folder: string): Found {
  const root = readJsonFile(join(folder, 'plugin.json'));
  if (root && text(root.$schema).includes(AP_SCHEMA)) return { dialect: 'agent-plugins', manifest: root };
  for (const [dialect, path] of MANIFESTS) {
    const manifest = readJsonFile(join(folder, path));
    if (manifest) return { dialect, manifest };
  }
  return { dialect: 'bare', manifest: null };
}

export function frontmatter(source: string): Node {
  const block = FRONT.exec(source)?.[1] ?? '';
  const out: Node = {};
  for (const line of block.split(/\r?\n/)) {
    const at = line.indexOf(':');
    if (at <= 0 || /^\s/.test(line)) continue;
    out[line.slice(0, at).trim()] = line.slice(at + 1).trim().replace(/^["']|["']$/g, '');
  }
  return out;
}

export function describedFile(path: string, fallbackName: string): Named {
  const source = isFile(path) && statSync(path).size <= MAX_TEXT_BYTES ? readFileSync(path, 'utf8') : '';
  const front = frontmatter(source);
  const body = source.replace(FRONT, '').split('\n').map((line) => line.trim()).find(Boolean) ?? '';
  return { name: text(front.name) || fallbackName, description: text(front.description) || body };
}

const pathsOf = (value: unknown): string[] => (typeof value === 'string' ? [value] : Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []);

export function skillFolders(folder: string, dialect: Dialect, manifest: Node | null): string[] {
  const listed = pathsOf(manifest?.skills).flatMap((path) => { const full = within(folder, path); return full ? [full] : []; });
  const defaults = isDir(join(folder, 'skills')) ? [join(folder, 'skills')] : [];
  const roots = listed.length && dialect !== 'claude' ? listed : [...defaults, ...listed];
  if (!roots.length && isFile(join(folder, 'SKILL.md'))) return [folder];
  return roots.flatMap((root) => (isFile(join(root, 'SKILL.md')) ? [root] : readdirSync(root).map((entry) => join(root, entry)).filter((dir) => isFile(join(dir, 'SKILL.md')))));
}

function commandFiles(dir: string, extensions: string[], prefix = ''): { path: string; name: string }[] {
  if (!isDir(dir)) return [];
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (isDir(full)) return commandFiles(full, extensions, `${prefix}${entry}:`);
    return extensions.includes(extname(entry)) ? [{ path: full, name: `${prefix}${basename(entry, extname(entry))}` }] : [];
  });
}

function commandsOf(folder: string, dialect: Dialect, manifest: Node | null): Named[] {
  const given = manifest?.commands;
  if (isNode(given)) return Object.entries(given).map(([name, spec]) => ({ name, description: isNode(spec) ? text(spec.description) : '' }));
  const listed = pathsOf(given).flatMap((path) => { const full = within(folder, path); return full ? [full] : []; });
  const files = listed.length ? listed.flatMap((full) => (isDir(full) ? commandFiles(full, COMMAND_EXTENSIONS[dialect]) : [{ path: full, name: basename(full, extname(full)) }])) : commandFiles(join(folder, 'commands'), COMMAND_EXTENSIONS[dialect]);
  return files.map((file) => describedFile(file.path, file.name));
}

function agentsOf(folder: string, manifest: Node | null): Named[] {
  const listed = pathsOf(manifest?.agents).flatMap((path) => { const full = within(folder, path); return full ? [full] : []; });
  const files = listed.length ? listed : isDir(join(folder, 'agents')) ? readdirSync(join(folder, 'agents')).filter((entry) => extname(entry) === '.md' || extname(entry) === '.mdc' || extname(entry) === '.markdown').map((entry) => join(folder, 'agents', entry)) : [];
  return files.map((path) => describedFile(path, basename(path, extname(path))));
}

function hooksOf(folder: string, manifest: Node | null): { lines: HookLine[]; cursor: boolean } {
  const given = manifest?.hooks;
  const file = typeof given === 'string' ? within(folder, given) : join(folder, 'hooks', 'hooks.json');
  const read = isNode(given) ? { hooks: given } : file ? readJsonFile(file) : null;
  const events = isNode(read?.hooks) ? read.hooks : {};
  const cursor = read?.version !== undefined;
  const lines = Object.entries(events).flatMap(([event, groups]) => (Array.isArray(groups) ? groups : []).flatMap((group: unknown) => {
    if (!isNode(group)) return [];
    if (typeof group.command === 'string') return [{ event, command: group.command }];
    return (Array.isArray(group.hooks) ? group.hooks : []).filter(isNode).map((hook) => ({ event, command: text(hook.command) || text(hook.url) || text(hook.type) }));
  }));
  return { lines, cursor };
}

export function mcpServersOf(folder: string, dialect: Dialect, manifest: Node | null): Record<string, Node> {
  const given = manifest?.mcpServers;
  const file = typeof given === 'string' ? within(folder, given) : join(folder, dialect === 'cursor' || dialect === 'agent-plugins' ? 'mcp.json' : '.mcp.json');
  const read = isNode(given) ? given : file ? readJsonFile(file) : null;
  const servers = isNode(read?.mcpServers) ? read.mcpServers : read ?? {};
  return Object.fromEntries(Object.entries(servers).filter(([, one]) => isNode(one)).map(([name, one]) => {
    const spec = isNode(one) ? { ...one } : {};
    if (spec.http_headers && !spec.headers) { spec.headers = spec.http_headers; delete spec.http_headers; }
    if (spec.type === 'streamable-http' || spec.type === 'streamable_http') spec.type = 'http';
    return [name, spec];
  }));
}

const kindOf = (spec: Node): McpServer['kind'] => (spec.type === 'sse' || spec.type === 'ws' || spec.type === 'http' ? spec.type : spec.url ? 'http' : 'stdio');

export function contentsOf(folder: string, found: Found, fallbackName: string): Contents {
  const { dialect, manifest } = found;
  const hooks = hooksOf(folder, manifest);
  const mcp = Object.entries(mcpServersOf(folder, dialect, manifest)).map(([name, spec]) => ({ name, kind: kindOf(spec), target: text(spec.command) ? [text(spec.command), ...pathsOf(spec.args)].join(' ') : text(spec.url) }));
  const skipped = [...SKIPPED_PARTS.filter(([path]) => existsSync(join(folder, path))).map(([, what]) => what), ...(hooks.cursor ? [CURSOR_HOOKS] : [])];
  return {
    name: text(manifest?.name) || fallbackName, version: text(manifest?.version), description: text(manifest?.description),
    skills: skillFolders(folder, dialect, manifest).map((dir) => describedFile(join(dir, 'SKILL.md'), basename(dir))),
    commands: commandsOf(folder, dialect, manifest), agents: agentsOf(folder, manifest),
    hooks: hooks.cursor ? [] : hooks.lines, mcp, bin: isDir(join(folder, 'bin')), skipped,
  };
}

export function asClaude(folder: string, found: Found, contents: Contents): void {
  if (found.dialect === 'claude') return;
  const skills = skillFolders(folder, found.dialect, found.manifest).map((dir) => `./${relative(folder, dir) || '.'}`);
  const manifest = { name: contents.name, ...(contents.version ? { version: contents.version } : {}), ...(contents.description ? { description: contents.description } : {}), ...(skills.length ? { skills } : {}) };
  mkdirSync(join(folder, '.claude-plugin'), { recursive: true });
  writeFileSync(join(folder, '.claude-plugin', 'plugin.json'), JSON.stringify(manifest, null, 2));
  const servers = mcpServersOf(folder, found.dialect, found.manifest);
  if (Object.keys(servers).length) writeFileSync(join(folder, '.mcp.json'), JSON.stringify({ mcpServers: servers }, null, 2));
  const hooks = join(folder, 'hooks', 'hooks.json');
  if (contents.skipped.includes(CURSOR_HOOKS) && isFile(hooks)) renameSync(hooks, join(folder, 'hooks', 'hooks.cursor.json'));
}

const OPTION_TYPES: Record<string, string> = { string: 'string', directory: 'string', file: 'string', number: 'number', boolean: 'boolean' };

function propertyOfOption(option: Node): Node {
  const choices = Array.isArray(option.options) ? option.options.map((one) => (isNode(one) ? text(one.value) || text(one.label) : String(one))) : [];
  const base: Node = { type: OPTION_TYPES[text(option.type)] ?? 'string', ...(text(option.title) ? { title: text(option.title) } : {}), ...(text(option.description) ? { description: text(option.description) } : {}) };
  if (option.sensitive === true) base.format = 'password';
  if (typeof option.min === 'number') base.minimum = option.min;
  if (typeof option.max === 'number') base.maximum = option.max;
  if (option.default !== undefined) base.default = option.default;
  if (!choices.length) return base;
  return option.multiple === true ? { ...base, type: 'array', items: { type: 'string', enum: choices } } : { ...base, enum: choices };
}

export function settingsSchemaOf(found: Found): Node | null {
  const manifest = found.manifest;
  if (isNode(manifest?.variables) && isNode(manifest.variables.properties)) return { type: 'object', ...manifest.variables };
  if (!isNode(manifest?.userConfig)) return null;
  const options = Object.entries(manifest.userConfig).filter(([, one]) => isNode(one));
  if (!options.length) return null;
  return {
    type: 'object',
    properties: Object.fromEntries(options.map(([key, one]) => [key, propertyOfOption(isNode(one) ? one : {})])),
    required: options.filter(([, one]) => isNode(one) && one.required === true).map(([key]) => key),
  };
}

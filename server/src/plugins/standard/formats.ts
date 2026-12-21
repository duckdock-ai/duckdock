import { isNode, textOf, type JsonNode } from '../../platform/jsonish.shared.js';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { jsonNode, readJson } from '../../platform/stored.js';

export const DIALECTS = ['agent-plugins', 'claude', 'cursor', 'codex', 'antigravity', 'copilot', 'bare'] as const;
export type Dialect = (typeof DIALECTS)[number];
type Node = JsonNode;
export interface Found { dialect: Dialect; manifest: Node | null }
export interface Named { name: string; description: string }
export interface McpServer { name: string; kind: 'stdio' | 'http' | 'sse' | 'ws'; target: string }
export interface HookLine { event: string; matcher: string; command: string; runs: boolean; timeout: number; async: boolean }
export interface Contents {
  name: string; version: string; description: string;
  skills: Named[]; commands: Named[]; agents: Named[]; hooks: HookLine[]; mcp: McpServer[];
  bin: boolean; skipped: string[];
}

const AP_SCHEMA = 'agent-plugins';
const MANIFESTS: [Dialect, string][] = [['antigravity', '.antigravity-plugin/plugin.json'], ['claude', '.claude-plugin/plugin.json'], ['cursor', '.cursor-plugin/plugin.json'], ['codex', '.codex-plugin/plugin.json'], ['copilot', '.plugin/plugin.json'], ['copilot', '.github/plugin/plugin.json']];
const COMMAND_EXTENSIONS: Record<Dialect, string[]> = { claude: ['.md'], codex: ['.md'], 'agent-plugins': ['.md'], bare: ['.md'], antigravity: ['.md'], copilot: ['.md'], cursor: ['.md', '.mdc', '.markdown', '.txt'] };
const MCP_FILES: Partial<Record<Dialect, string[]>> = { cursor: ['mcp.json'], 'agent-plugins': ['mcp.json'], antigravity: ['mcp_config.json', 'mcp.json'] };
const HOOK_FILES: Partial<Record<Dialect, string>> = { antigravity: 'hooks.json', copilot: 'hooks.json' };
const AGENT_SUFFIX = /\.agent$/;
const FOLDER_AGENT = 'agent.md';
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
  return root && text(root.name) ? { dialect: 'copilot', manifest: root } : { dialect: 'bare', manifest: null };
}

function linesOf(block: string): Node {
  const out: Node = {};
  for (const line of block.split(/\r?\n/)) {
    const at = line.indexOf(':');
    if (at <= 0 || /^\s/.test(line)) continue;
    out[line.slice(0, at).trim()] = line.slice(at + 1).trim().replace(/^["']|["']$/g, '');
  }
  return out;
}

export function frontmatter(source: string): Node {
  const block = FRONT.exec(source)?.[1] ?? '';
  try {
    const read: unknown = Bun.YAML.parse(block);
    return isNode(read) ? read : {};
  } catch {
    return linesOf(block);
  }
}

export function describedFile(path: string, fallbackName: string): Named {
  const source = isFile(path) && statSync(path).size <= MAX_TEXT_BYTES ? readFileSync(path, 'utf8') : '';
  const front = frontmatter(source);
  const body = source.replace(FRONT, '').split('\n').map((line) => line.trim()).find(Boolean) ?? '';
  return { name: text(front.name).trim() || fallbackName, description: text(front.description).trim() || body };
}

const pathsOf = (value: unknown): string[] => (typeof value === 'string' ? [value] : Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []);
const GLOB = /[*?[{]/;
const HERE = /^\.\//;
const LEAVES = /(^|[\\/])\.\.([\\/]|$)/;

function matched(folder: string, pattern: string): string[] {
  if (!GLOB.test(pattern)) { const full = within(folder, pattern); return full && existsSync(full) ? [full] : []; }
  if (isAbsolute(pattern) || LEAVES.test(pattern)) return [];
  const glob = new Bun.Glob(pattern.replace(HERE, '').replace(/\/$/, ''));
  return [...glob.scanSync({ cwd: folder, onlyFiles: false, dot: true })].sort().flatMap((path) => { const full = within(folder, path); return full ? [full] : []; });
}

export const listedPaths = (folder: string, value: unknown): string[] => [...new Set(pathsOf(value).flatMap((pattern) => matched(folder, pattern)))];

export function skillFolders(folder: string, dialect: Dialect, manifest: Node | null): string[] {
  const listed = listedPaths(folder, manifest?.skills).filter(isDir);
  const defaults = isDir(join(folder, 'skills')) ? [resolve(folder, 'skills')] : [];
  const roots = [...new Set(listed.length && dialect !== 'claude' ? listed : [...defaults, ...listed])];
  if (!roots.length && isFile(join(folder, 'SKILL.md'))) return [folder];
  return [...new Set(roots.flatMap((root) => (isFile(join(root, 'SKILL.md')) ? [root] : readdirSync(root).map((entry) => join(root, entry)).filter((dir) => isFile(join(dir, 'SKILL.md'))))))];
}

function commandFiles(dir: string, extensions: string[], prefix = ''): { path: string; name: string }[] {
  if (!isDir(dir)) return [];
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (isDir(full)) return commandFiles(full, extensions, `${prefix}${entry}:`);
    return extensions.includes(extname(entry)) ? [{ path: full, name: `${prefix}${basename(entry, extname(entry))}` }] : [];
  });
}

export function commandFilesOf(folder: string, dialect: Dialect, manifest: Node | null): { path: string; name: string }[] {
  const given = manifest?.commands;
  if (isNode(given)) return [];
  const listed = listedPaths(folder, given);
  return listed.length ? listed.flatMap((full) => (isDir(full) ? commandFiles(full, COMMAND_EXTENSIONS[dialect]) : [{ path: full, name: basename(full, extname(full)) }])) : commandFiles(join(folder, 'commands'), COMMAND_EXTENSIONS[dialect]);
}

function commandsOf(folder: string, dialect: Dialect, manifest: Node | null): Named[] {
  const given = manifest?.commands;
  if (isNode(given)) return Object.entries(given).map(([name, spec]) => ({ name, description: isNode(spec) ? text(spec.description) : '' }));
  return commandFilesOf(folder, dialect, manifest).map((file) => describedFile(file.path, file.name));
}

const AGENT_EXTENSIONS = new Set(['.md', '.mdc', '.markdown']);
const agentFilesIn = (dir: string): string[] => (isDir(dir) ? readdirSync(dir).map((entry) => join(dir, entry)).flatMap((path) => (isFile(path) && AGENT_EXTENSIONS.has(extname(path)) ? [path] : isFile(join(path, FOLDER_AGENT)) ? [join(path, FOLDER_AGENT)] : [])) : []);
export const agentName = (path: string): string => (basename(path) === FOLDER_AGENT ? basename(dirname(path)) : basename(path, extname(path)).replace(AGENT_SUFFIX, ''));

export function agentFiles(folder: string, manifest: Node | null): string[] {
  const listed = listedPaths(folder, manifest?.agents);
  const files = listed.length ? listed.flatMap((path) => (isDir(path) ? agentFilesIn(path) : AGENT_EXTENSIONS.has(extname(path)) && isFile(path) ? [path] : [])) : agentFilesIn(join(folder, 'agents'));
  return [...new Set(files)];
}

const agentsOf = (folder: string, manifest: Node | null): Named[] => agentFiles(folder, manifest).map((path) => describedFile(path, agentName(path)));

export function hookFileOf(folder: string, dialect: Dialect, manifest: Node | null): string | null {
  const given = manifest?.hooks;
  if (typeof given === 'string') return within(folder, given);
  const own = HOOK_FILES[dialect];
  return own && isFile(join(folder, own)) ? join(folder, own) : join(folder, 'hooks', 'hooks.json');
}

const COMMAND_HOOK = 'command';
const secondsOf = (value: unknown): number => (typeof value === 'number' && value > 0 ? value : 0);

export function hooksOf(folder: string, dialect: Dialect, manifest: Node | null): { lines: HookLine[]; cursor: boolean } {
  const given = manifest?.hooks;
  const file = hookFileOf(folder, dialect, manifest);
  const read = isNode(given) ? { hooks: given } : file ? readJsonFile(file) : null;
  const events = isNode(read?.hooks) ? read.hooks : {};
  const cursor = read?.version !== undefined;
  const lines = Object.entries(events).flatMap(([event, groups]) => (Array.isArray(groups) ? groups : []).flatMap((group: unknown) => {
    if (!isNode(group)) return [];
    const matcher = text(group.matcher);
    if (typeof group.command === 'string') return [{ event, matcher, command: group.command, runs: false, timeout: 0, async: false }];
    return (Array.isArray(group.hooks) ? group.hooks : []).filter(isNode).map((hook) => ({ event, matcher, command: text(hook.command) || text(hook.url) || text(hook.type), runs: (text(hook.type) || COMMAND_HOOK) === COMMAND_HOOK && !!text(hook.command), timeout: secondsOf(hook.timeout), async: hook.async === true }));
  }));
  return { lines, cursor };
}

export function mcpServersOf(folder: string, dialect: Dialect, manifest: Node | null): Record<string, Node> {
  const given = manifest?.mcpServers;
  const file = typeof given === 'string' ? within(folder, given) : (MCP_FILES[dialect] ?? ['.mcp.json']).map((name) => join(folder, name)).find(isFile) ?? null;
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
  const hooks = hooksOf(folder, dialect, manifest);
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
  const hookFile = hookFileOf(folder, found.dialect, found.manifest);
  const hooksElsewhere = hookFile && !contents.skipped.includes(CURSOR_HOOKS) && isFile(hookFile) && hookFile !== join(folder, 'hooks', 'hooks.json') ? hookFile : null;
  const agents = found.manifest?.agents === undefined && found.dialect !== 'antigravity' && found.dialect !== 'copilot' ? [] : agentFiles(folder, found.manifest).map((file) => `./${relative(folder, file)}`);
  const manifest = { name: contents.name, ...(contents.version ? { version: contents.version } : {}), ...(contents.description ? { description: contents.description } : {}), ...(skills.length ? { skills } : {}), ...(agents.length ? { agents } : {}), ...(hooksElsewhere ? { hooks: `./${relative(folder, hooksElsewhere)}` } : {}) };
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

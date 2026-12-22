import { gitDirOf } from '../platform/shadow.js';
import { gitPlacesOf } from './gitPlaces.js';
import { BWRAP_RUNNER_PLACE } from '../agents/adapters/duckdock/linuxSandbox.js';
import { existsSync, lstatSync, mkdirSync, readdirSync } from 'node:fs';
import { real } from '../agents/adapters/duckdock/scope.js';
import { PATCH_TOOL, patchPaths } from '../agents/adapters/duckdock/patchText.js';
import { SEARCH_TOOL } from '../agents/adapters/duckdock/webSearch.js';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { NETWORK_ASK, type AgentRuntime, type GuardVerdict, type Isolation, type LocalReach, type ShutReads } from '../agents/adapters/types.js';
import { ownPorts } from '../platform/http.js';
import { isPrivateName, privateAddressesOf } from '../platform/net.js';
import { isIPv6 } from 'node:net';
import { m } from '../platform/i18n.js';
import { touchesGitFolder } from '../platform/pathGuard.js';
import { createHash } from 'node:crypto';
import { commandDenial, GLOB_MARK } from './commandFloor.js';
import { DUCKDOCK_TOOL } from '../platform/toolServer.js';
import { grantedSockets } from '../settings/config.js';

const PROTECTED = [/(^|\/)\.env(\.|$)/, /(^|\/)id_(rsa|ed25519)/, /\.pem$/];
const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', PATCH_TOOL]);
export const fileWriters = (): string[] => [...WRITE_TOOLS];
const HOST_COMMAND_TOOLS = new Set([`${DUCKDOCK_TOOL}start_process`]);
const SHELL_TOOL = 'Bash';

export const isolated = (project: { isolation: string }) => project.isolation !== 'off';
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1'];
const PRIVATE_PLACES = ['.ssh', '.aws', '.gnupg', '.netrc', '.npmrc', '.bunfig.toml', '.yarnrc', join('.config', 'gh'), join('.cargo', 'credentials'), join('.cargo', 'credentials.toml')];
const TOOL_PLACES = [
  '.gitconfig', join('.config', 'git'), '.bun', '.npm', '.node-gyp', '.cache', '.yarn', '.pnpm-store',
  '.nvm', '.volta', '.fnm', '.asdf', join('.local', 'bin'), '.cargo', '.rustup', 'go', '.deno', '.pyenv', '.gradle', '.m2',
  join('Library', 'Caches'), join('Library', 'pnpm'),
];
const NODE_INSTALLS = [
  join('.nvm', 'versions', 'node'), join('.volta', 'tools', 'image', 'node'), join('.fnm', 'node-versions'), join('.local', 'share', 'fnm', 'node-versions'),
  join('.asdf', 'installs', 'nodejs'), join('.local', 'share', 'mise', 'installs', 'node'),
];
const FNM_INSTALLATION = 'installation';
export const SYSTEM_NODE_PREFIXES = ['/opt/homebrew', '/usr/local', '/home/linuxbrew/.linuxbrew'];
const PREFIX_CREDENTIALS = [join('etc', 'npmrc'), join('lib', 'node_modules', 'npm', 'npmrc')];
const PLACE_CREDENTIALS = ['.npmrc', 'npmrc', '.yarnrc.yml', '.yarnrc', '.bunfig.toml', 'auth.json', join('etc', 'npmrc')];
const foldersIn = (folder: string): string[] => { try { return readdirSync(folder, { withFileTypes: true }).filter((one) => one.isDirectory()).map((one) => join(folder, one.name)); } catch { return []; } };
const installsOf = (user: string): string[] => NODE_INSTALLS.flatMap((name) => foldersIn(join(user, name))).flatMap((install) => [install, join(install, FNM_INSTALLATION)]);
export function nodeCredentials(user: string, prefixes: string[] = SYSTEM_NODE_PREFIXES): string[] {
  const places = TOOL_PLACES.map((name) => join(user, name)).flatMap((place) => PLACE_CREDENTIALS.map((name) => join(place, name)));
  const installed = [...installsOf(user), ...prefixes].flatMap((prefix) => PREFIX_CREDENTIALS.map((name) => join(prefix, name)));
  return [...new Set([...places, ...installed])].filter((path) => existsSync(path) && !lstatSync(path).isDirectory());
}
const READ_TOOLS: Record<string, string> = { Read: 'file_path', NotebookRead: 'notebook_path', Grep: 'path', Glob: 'path', LS: 'path' };

const PAGE_TOOLS = new Set(['WebFetch', 'mcp__playwright__browser_navigate']);
const HTTP_DEFAULT_PORT = 80;
const HTTPS_DEFAULT_PORT = 443;
export const LOCAL_RULE = 'localhost';
const ANY_PORT = '*';
export const ANY_LOCAL_PORT = `${LOCAL_RULE}:${ANY_PORT}`;

interface HostParts { name: string; port: number | null; anyPort: boolean }
export function hostParts(host: string): HostParts {
  const lower = host.trim().toLowerCase();
  const bracketed = /^\[([^\]]+)\](?::(\d+|\*))?$/.exec(lower);
  const [name, port] = bracketed ? [bracketed[1] ?? '', bracketed[2] ?? ''] : lower.split(':').length === 2 ? lower.split(':') : [lower, ''];
  return { name: name ?? '', port: port && /^\d+$/.test(port) ? Number(port) : null, anyPort: port === ANY_PORT };
}
export const isLocalName = (name: string): boolean => LOCAL_HOSTS.includes(name);
const hostOfUrl = (url: unknown): string => {
  try {
    const parsed = new URL(String(url));
    return `${parsed.hostname}:${parsed.port || (parsed.protocol === 'https:' ? HTTPS_DEFAULT_PORT : HTTP_DEFAULT_PORT)}`;
  } catch { return String(url); }
};
const hostAsked = (input: Record<string, unknown>): string => (input.port ? `${String(input.host ?? '')}:${String(input.port)}` : String(input.host ?? ''));

export function localReachOf(rules: string[] | null, own: number[] = []): LocalReach {
  const never = ownPorts();
  const sockets = grantedSockets();
  if (!rules) return { any: true, ports: own.filter((port) => !never.includes(port)), never, sockets };
  const local = rules.map(hostParts).filter((rule) => isLocalName(rule.name));
  const ports = [...local.flatMap((rule) => (rule.port === null ? [] : [rule.port])), ...own];
  return { any: local.some((rule) => rule.anyPort), ports: [...new Set(ports)].filter((port) => !never.includes(port)), never, sockets };
}
export const localAllowed = (port: number | null, reach: LocalReach): boolean => port !== null && !reach.never.includes(port) && (reach.any || reach.ports.includes(port));

function localVerdict(host: string, port: number | null, at: Guarded): GuardVerdict {
  if (port === null || ownPorts().includes(port)) return { allow: false, reason: m().denyOwnPort(host) };
  if (localAllowed(port, localReachOf(at.hosts, at.localPorts?.() ?? []))) return { allow: true };
  const subject = `${LOCAL_RULE}:${port}`;
  return { allow: false, reason: m().denyHost(subject), host: subject };
}
function hostVerdict(host: string, at: Guarded): GuardVerdict {
  const { name, port } = hostParts(host);
  if (isLocalName(name)) return localVerdict(host, port, at);
  if (!at.hosts || hostAllowed(host, at.hosts)) return { allow: true };
  return { allow: false, reason: m().denyHost(host), host: name };
}
function pageVerdict(url: unknown, at: Guarded): GuardVerdict {
  const verdict = hostVerdict(hostOfUrl(url), at);
  if (!verdict.host) return verdict;
  const { name } = hostParts(verdict.host);
  return isLocalName(name) || isPrivateName(name) ? verdict : { allow: false, reason: m().denyPage(verdict.host), page: { host: verdict.host, url: String(url) } };
}
const addressHost = (address: string, port: number | null): string => `${isIPv6(address) ? `[${address}]` : address}:${port ?? ''}`;
export async function pageAddressVerdict(tool: string, input: Record<string, unknown>, at: Guarded): Promise<GuardVerdict | null> {
  if (!PAGE_TOOLS.has(tool) || !at.hosts) return null;
  const { name, port } = hostParts(hostOfUrl(input.url));
  for (const address of await privateAddressesOf(name)) {
    const verdict = hostVerdict(addressHost(address, port), at);
    if (!verdict.allow) return verdict;
  }
  return null;
}
function webVerdict(tool: string, input: Record<string, unknown>, at: Guarded): GuardVerdict | null {
  if (tool === SEARCH_TOOL) return at.hosts ? { allow: false, reason: m().denyWebSearch, search: String(input.query ?? '').trim() } : null;
  if (tool === NETWORK_ASK) return hostVerdict(hostAsked(input), at);
  return PAGE_TOOLS.has(tool) ? pageVerdict(input.url, at) : null;
}

const originsOf = (hosts: string[]) => hosts.flatMap((h) => [`http://${h}`, `https://${h}`]);
const LOCAL_ORIGIN_NAMES = LOCAL_HOSTS.filter((h) => !h.includes(':'));
export function browserOrigins(hosts: string[], own: number[] = []): string[] {
  const named = hosts.map(hostParts).filter((rule) => !isLocalName(rule.name)).map((rule) => rule.name.replace(/^\*\./, ''));
  const reach = localReachOf(hosts, own);
  const local = LOCAL_ORIGIN_NAMES.flatMap((name) => (reach.any ? [`${name}:*`] : reach.ports.map((port) => `${name}:${port}`)));
  return [...originsOf(local), ...originsOf(named.map((name) => `${name}:*`))];
}
export const blockedOrigins = (): string[] => originsOf(LOCAL_ORIGIN_NAMES.flatMap((name) => ownPorts().map((port) => `${name}:${port}`)));

export const PRIVATE_NETWORK = '(private network)';
export function hostRuleMatches(host: string, rule: string): boolean {
  const { name, port } = hostParts(host);
  if (rule === PRIVATE_NETWORK) return isPrivateName(name);
  const wanted = hostParts(rule);
  if (isLocalName(wanted.name)) return isLocalName(name) && port !== null && !ownPorts().includes(port) && (wanted.anyPort || wanted.port === port);
  return rule.startsWith('*.') ? name.endsWith(rule.slice(1)) : name === rule;
}
export function hostAllowed(host: string, allowed: string[]): boolean {
  const { name, port } = hostParts(host);
  if (isLocalName(name)) return localAllowed(port, localReachOf(allowed));
  return allowed.some((rule) => hostRuleMatches(host, rule));
}

export const realOf = real;
const KEPT_SECRET = ['duckdock.db', 'duckdock.db-wal', 'duckdock.db-shm', 'local.key', 'open.html', 'backups'];
const inside = (path: string, folder: string) => path === folder || path.startsWith(folder + sep);
const bothForms = (paths: string[]): string[] => [...new Set(paths.flatMap((path) => [resolve(path), real(path)]))];
interface Entry { path: string; link: boolean }
function childrenOf(folder: string): Entry[] {
  try { return readdirSync(folder, { withFileTypes: true }).map((one) => ({ path: join(folder, one.name), link: one.isSymbolicLink() })); } catch { return []; }
}
const entryAt = (path: string): Entry => ({ path, link: lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() === true });
interface Walk { hidden: Set<string>; links: Set<string>; passable: Set<string>; folders: string[] }
const freshWalk = (): Walk => ({ hidden: new Set(), links: new Set(), passable: new Set(), folders: [] });
function walkUnder(walk: Walk, folder: string, kept: string[], secret: string[]): Walk {
  const root = real(folder);
  const paths = bothForms(kept).filter((one) => inside(one, root));
  const hide = ({ path, link }: Entry) => {
    if (paths.some((one) => one === path)) return;
    if (!paths.some((one) => inside(one, path))) {
      walk.hidden.add(path);
      if (link) walk.links.add(path);
      return;
    }
    walk.passable.add(path);
    childrenOf(path).forEach(hide);
  };
  walk.folders.push(root);
  walk.passable.add(root);
  [...secret.map((name) => entryAt(join(root, name))), ...childrenOf(root)].forEach(hide);
  return walk;
}
function realHidden(walk: Walk): string[] {
  const parents = new Map<string, string>();
  const realParent = (path: string) => parents.get(path) ?? parents.set(path, real(path)).get(path) ?? path;
  return [...walk.hidden].map((path) => (walk.links.has(path) ? real(path) : join(realParent(dirname(path)), basename(path))));
}
export const hiddenAround = (home: string, kept: string[]): string[] => [...walkUnder(freshWalk(), home, kept, KEPT_SECRET).hidden];

function withParents(path: string): string[] {
  const parent = dirname(path);
  return parent === path ? [path] : [path, ...withParents(parent)];
}
function shutOf(walk: Walk, kept: string[]): ShutReads {
  const folders = [...new Set(walk.folders.map(real))];
  const under = (path: string) => folders.some((folder) => inside(path, folder));
  const passable = bothForms([...walk.passable]).filter(under);
  const open = bothForms(kept).filter(under);
  const holders = new Set([...open, ...passable].flatMap(withParents));
  const opened = new Set(open);
  const covered = (path: string) => under(path) && !holders.has(path) && !withParents(path).some((one) => opened.has(one));
  return { folders, passable, kept: open, loose: [...new Set(realHidden(walk))].filter((path) => !covered(path)) };
}

const PRIVATE_FOLDER = 0o700;
const TEMP_NAMES = ['TMPDIR', 'TMP', 'TEMP', 'CLAUDE_CODE_TMPDIR'];
export function runTemp(folder: string): Record<string, string> {
  mkdirSync(folder, { recursive: true, mode: PRIVATE_FOLDER });
  const at = real(folder);
  return { DUCKDOCK_HOME: at, ...Object.fromEntries(TEMP_NAMES.map((name) => [name, at])) };
}

const TOOL_CACHES_FOLDER = 'tool-caches';
const REPO_KEY_HEX = 12;
const TOOL_CACHES: Record<string, string> = {
  BUN_INSTALL_CACHE_DIR: 'bun', npm_config_cache: 'npm', YARN_CACHE_FOLDER: 'yarn', npm_config_store_dir: 'pnpm',
  PIP_CACHE_DIR: 'pip', UV_CACHE_DIR: 'uv', POETRY_CACHE_DIR: 'poetry', GOCACHE: 'go-build', GOMODCACHE: 'go-mod', DENO_DIR: 'deno',
};
function toolCachesOf(home: string, repo: string): string {
  const folder = join(home, TOOL_CACHES_FOLDER, `${basename(repo)}-${createHash('sha256').update(resolve(repo)).digest('hex').slice(0, REPO_KEY_HEX)}`);
  mkdirSync(folder, { recursive: true, mode: PRIVATE_FOLDER });
  return real(folder);
}
export function toolCacheEnv(home: string, repo: string): Record<string, string> {
  const at = toolCachesOf(home, repo);
  return Object.fromEntries(Object.entries(TOOL_CACHES).map(([name, place]) => [name, join(at, place)]));
}

export class PlaceRefused extends Error {}
export function sandboxRefusal(runtime: Pick<AgentRuntime, 'label' | 'sandboxShuts'>, folder: string, env: Record<string, string>): string | null {
  const at = realOf(folder);
  const shut = (runtime.sandboxShuts?.(env) ?? []).find((one) => inside(at, realOf(one)));
  return shut ? m().sandboxShuts(runtime.label, folder, shut) : null;
}
export function refuseShutPlace(runtime: Pick<AgentRuntime, 'label' | 'sandboxShuts'>, folder: string, env: Record<string, string>, sandboxed: boolean): void {
  const refusal = sandboxed ? sandboxRefusal(runtime, folder, env) : null;
  if (refusal) throw new PlaceRefused(refusal);
}

export const LOOKED_UP_ABOVE = [
  'package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'bun.lock', 'bun.lockb', 'yarn.lock', 'pnpm-lock.yaml', 'pnpm-workspace.yaml',
  'lerna.json', 'nx.json', 'turbo.json', 'tsconfig.json', 'jsconfig.json', 'deno.json', 'deno.jsonc', 'biome.json', '.editorconfig',
  '.nvmrc', '.node-version', '.tool-versions', 'pyproject.toml', 'setup.cfg', 'Cargo.toml', 'Cargo.lock', 'go.mod', 'go.work', 'Gemfile', 'composer.json',
];
const isPlainFile = (path: string): boolean => lstatSync(path, { throwIfNoEntry: false })?.isFile() === true;
export function lookedUpAbove(kept: string[], roots: string[]): string[] {
  const shut = roots.map(real);
  const inShut = (path: string) => shut.some((root) => inside(path, root));
  const above = new Set(bothForms(kept).filter(inShut).flatMap((path) => withParents(dirname(path)).filter(inShut)));
  const open = bothForms(kept);
  return [...above].flatMap((folder) => LOOKED_UP_ABOVE.map((name) => join(folder, name))).filter((path) => !open.some((one) => inside(path, one)) && isPlainFile(path));
}

export interface RunPlace { worktree: string; repo: string; home: string; scratch: string; readOnly: boolean; user: string; runtime: string[]; branch: string | null; local: LocalReach; ownCheckout?: boolean; nodePrefixes?: string[] }
export function isolationOf(place: RunPlace): Isolation {
  const store = gitDirOf(place.repo);
  const caches = place.readOnly ? [] : [toolCachesOf(place.home, place.repo)];
  const places = [place.worktree, store, place.scratch, ...caches, BWRAP_RUNNER_PLACE, ...place.runtime, ...TOOL_PLACES.map((name) => join(place.user, name))];
  const kept = [...places, ...lookedUpAbove(places, [place.home, place.user, tmpdir()])];
  const credentials = nodeCredentials(place.user, place.nodePrefixes);
  const inUser = credentials.filter((path) => inside(path, place.user)).map((path) => relative(place.user, path));
  const walk = walkUnder(walkUnder(walkUnder(freshWalk(), place.home, kept, KEPT_SECRET), place.user, kept, [...PRIVATE_PLACES, ...inUser]), tmpdir(), kept, []);
  for (const path of credentials.filter((one) => !inside(one, place.user))) walk.hidden.add(path);
  const git = gitPlacesOf(place.worktree, store, place.branch, place.ownCheckout === true);
  return {
    write: place.readOnly ? [place.scratch] : [place.worktree, place.scratch, ...caches, ...git.write],
    denyWrite: [...git.denyWrite, ...(place.readOnly ? [place.worktree] : [])],
    denyRead: [...walk.hidden],
    read: [place.worktree, store],
    shut: shutOf(walk, kept),
    local: place.local,
  };
}

const fromHome = (path: string) => (path === '~' || path.startsWith(`~${sep}`) ? join(homedir(), path.slice(1)) : path);
const fixedPart = (pattern: string) => pattern.split(sep).filter((_, i, parts) => !parts.slice(0, i + 1).some((part) => GLOB_MARK.test(part))).join(sep);
function readPaths(tool: string, input: Record<string, unknown>): string[] {
  const field = READ_TOOLS[tool];
  if (!field) return [];
  const asked = [String(input[field] ?? '')];
  const pattern = fromHome(String(input.pattern ?? ''));
  if (tool === 'Glob' && pattern.startsWith(sep)) asked.push(fixedPart(pattern) || sep);
  return asked.filter(Boolean).map(fromHome);
}
function shutAt(shut: ShutReads | undefined, path: string): boolean {
  if (!shut) return false;
  return shut.folders.some((one) => inside(path, one)) && !shut.kept.some((one) => inside(path, one));
}
function readVerdict(at: Guarded, tool: string, input: Record<string, unknown>): GuardVerdict | null {
  const asked = readPaths(tool, input);
  if ((!at.unreadable?.length && !at.shut) || !asked.length) return null;
  const hidden = at.shut ? at.shut.loose : (at.unreadable ?? []).map(realOf);
  for (const raw of asked) {
    const abs = realOf(resolve(at.cwd, raw));
    if (hidden.some((one) => inside(abs, one)) || shutAt(at.shut, abs)) return { allow: false, reason: m().denyHiddenRead(raw) };
  }
  return null;
}

function writeVerdict(cwd: string, raw: string): GuardVerdict | null {
  const root = realOf(cwd);
  const abs = realOf(resolve(cwd, raw));
  if (!inside(abs, root)) return { allow: false, reason: m().denyOutsideWorktree(raw) };
  const rel = abs.slice(root.length + 1);
  return touchesGitFolder(rel) || PROTECTED.some((re) => re.test(rel)) ? { allow: false, reason: m().denyProtectedPath(rel) } : null;
}

export interface Guarded { cwd: string; readOnly: boolean; hosts: string[] | null; unreadable?: string[]; shut?: ShutReads; localPorts?: () => number[] }
export function guard(at: Guarded, tool: string, input: Record<string, unknown>): GuardVerdict {
  const { cwd, readOnly } = at;
  const web = webVerdict(tool, input, at);
  if (web) return web;
  if (tool === NETWORK_ASK) return { allow: true };
  const read = readVerdict(at, tool, input);
  if (read) return read;
  if (WRITE_TOOLS.has(tool)) {
    if (readOnly) return { allow: false, reason: m().denyReadOnlyWrite };
    const paths = tool === PATCH_TOOL ? patchPaths(String(input.input ?? '')) : [String(input.file_path ?? input.notebook_path ?? '')];
    const refused = paths.map((raw) => writeVerdict(cwd, raw)).find((verdict) => verdict !== null);
    if (refused) return refused;
  }
  if (HOST_COMMAND_TOOLS.has(tool) && readOnly) return { allow: false, reason: m().denyReadOnlyProcess };
  if (tool === SHELL_TOOL || HOST_COMMAND_TOOLS.has(tool)) {
    const denial = commandDenial(String(input.command ?? ''));
    if (denial) return { allow: false, reason: m()[denial] };
  }
  return { allow: true };
}

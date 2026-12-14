import { gitDirOf } from '../platform/shadow.js';
import { readdirSync } from 'node:fs';
import { real } from '../agents/adapters/duckdock/scope.js';
import { PATCH_TOOL, patchPaths } from '../agents/adapters/duckdock/patchText.js';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { NETWORK_ASK, type AgentRuntime, type GuardVerdict, type Isolation } from '../agents/adapters/types.js';
import { m } from '../platform/i18n.js';
import { commandDenial, GLOB_MARK } from './commandFloor.js';
import { DUCKDOCK_TOOL } from '../platform/toolServer.js';

const PROTECTED = [/(^|\/)\.env(\.|$)/, /(^|\/)\.git\//, /(^|\/)id_(rsa|ed25519)/, /\.pem$/];
const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', PATCH_TOOL]);
export const fileWriters = (): string[] => [...WRITE_TOOLS];
const HOST_COMMAND_TOOLS = new Set([`${DUCKDOCK_TOOL}start_process`]);
const SHELL_TOOL = 'Bash';

export const isolated = (project: { isolation: string }) => project.isolation !== 'off';
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1'];
const PRIVATE_PLACES = ['.ssh', '.aws', '.gnupg', '.netrc', '.npmrc', join('.config', 'gh')];
const TOOL_PLACES = [
  '.gitconfig', join('.config', 'git'), '.bun', '.bunfig.toml', '.npm', '.node-gyp', '.cache', '.yarn', '.yarnrc', '.pnpm-store',
  '.nvm', '.volta', '.fnm', '.asdf', join('.local', 'bin'), '.cargo', '.rustup', 'go', '.deno', '.pyenv', '.gradle', '.m2',
  join('Library', 'Caches'), join('Library', 'pnpm'),
];
const READ_TOOLS: Record<string, string> = { Read: 'file_path', NotebookRead: 'notebook_path', Grep: 'path', Glob: 'path', LS: 'path' };
const GIT_HOOKS = 'hooks';
const GIT_CONFIG = 'config';

const URL_TOOLS = new Set(['WebFetch', 'mcp__playwright__browser_navigate']);
const SEARCH_TOOL = 'WebSearch';
const hostOfUrl = (url: unknown): string => { try { return new URL(String(url)).host; } catch { return String(url); } };

function webVerdict(tool: string, input: Record<string, unknown>, hosts: string[] | null): GuardVerdict | null {
  if (!hosts) return null;
  if (tool === SEARCH_TOOL) return { allow: false, reason: m().denyWebSearch };
  if (tool === NETWORK_ASK) return hostVerdict(String(input.host ?? ''), hosts);
  return URL_TOOLS.has(tool) ? hostVerdict(hostOfUrl(input.url), hosts) : null;
}
const hostVerdict = (host: string, hosts: string[]): GuardVerdict => (hostAllowed(host, hosts) ? { allow: true } : { allow: false, reason: m().denyHost(host), host: host.toLowerCase().replace(/:\d+$/, '') });

export function browserOrigins(hosts: string[]): string[] {
  const named = hosts.map((rule) => rule.replace(/^\*\./, ''));
  return [...LOCAL_HOSTS.filter((h) => !h.includes(':')), ...named].flatMap((h) => [`http://${h}:*`, `https://${h}:*`]);
}

const hostNameOf = (host: string) => host.toLowerCase().replace(/:\d+$/, '');
export const hostRuleMatches = (host: string, rule: string): boolean => { const name = hostNameOf(host); return rule.startsWith('*.') ? name.endsWith(rule.slice(1)) : name === rule; };
export function hostAllowed(host: string, allowed: string[]): boolean {
  if (LOCAL_HOSTS.includes(hostNameOf(host))) return true;
  return allowed.some((rule) => hostRuleMatches(host, rule));
}

export const realOf = real;
const KEPT_SECRET = ['duckdock.db', 'duckdock.db-wal', 'duckdock.db-shm', 'local.key', 'backups'];
const inside = (path: string, folder: string) => path === folder || path.startsWith(folder + sep);
function childrenOf(folder: string): string[] {
  try { return readdirSync(folder).map((name) => join(folder, name)); } catch { return []; }
}
function hiddenOf(places: string[], kept: string[]): string[] {
  const paths = kept.map((one) => resolve(one));
  const hidden = new Set<string>();
  const hide = (place: string) => {
    if (paths.some((one) => one === place)) return;
    if (paths.some((one) => inside(one, place))) childrenOf(place).forEach(hide); else hidden.add(place);
  };
  places.map((one) => resolve(one)).forEach(hide);
  return [...hidden];
}
const hiddenUnder = (home: string, kept: string[], secret: string[]): string[] => hiddenOf([...secret.map((name) => join(home, name)), ...childrenOf(resolve(home))], kept);
export const hiddenAround = (home: string, kept: string[]): string[] => hiddenUnder(home, kept, KEPT_SECRET);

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

export interface RunPlace { worktree: string; repo: string; home: string; scratch: string; readOnly: boolean; user: string; runtime: string[] }
export function isolationOf(place: RunPlace): Isolation {
  const store = gitDirOf(place.repo);
  const kept = [place.worktree, store, place.scratch, ...place.runtime, ...TOOL_PLACES.map((name) => join(place.user, name))];
  const hidden = new Set([...hiddenAround(place.home, kept), ...hiddenUnder(place.user, kept, PRIVATE_PLACES)]);
  return {
    write: place.readOnly ? [place.scratch] : [place.worktree, store, place.scratch],
    denyWrite: [join(store, GIT_HOOKS), join(store, GIT_CONFIG), ...(place.readOnly ? [place.worktree] : [])],
    denyRead: [...hidden],
    read: [place.worktree, store],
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
function readVerdict(at: Guarded, tool: string, input: Record<string, unknown>): GuardVerdict | null {
  if (!at.unreadable?.length) return null;
  const hidden = at.unreadable.map(realOf);
  for (const raw of readPaths(tool, input)) {
    const abs = realOf(resolve(at.cwd, raw));
    if (hidden.some((one) => inside(abs, one))) return { allow: false, reason: m().denyHiddenRead(raw) };
  }
  return null;
}

function writeVerdict(cwd: string, raw: string): GuardVerdict | null {
  const root = realOf(cwd);
  const abs = realOf(resolve(cwd, raw));
  if (!inside(abs, root)) return { allow: false, reason: m().denyOutsideWorktree(raw) };
  const rel = abs.slice(root.length + 1);
  return PROTECTED.some((re) => re.test(rel)) ? { allow: false, reason: m().denyProtectedPath(rel) } : null;
}

export interface Guarded { cwd: string; readOnly: boolean; hosts: string[] | null; unreadable?: string[] }
export function guard(at: Guarded, tool: string, input: Record<string, unknown>): GuardVerdict {
  const { cwd, readOnly } = at;
  const web = webVerdict(tool, input, at.hosts);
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

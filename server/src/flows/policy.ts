import { gitDirOf } from '../platform/shadow.js';
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { z } from 'zod';
import { listOf, readJson } from '../platform/stored.js';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { NETWORK_ASK, type GuardVerdict, type Isolation } from '../agents/adapters/types.js';
import { m, type Messages } from '../platform/i18n.js';

const PROTECTED = [/(^|\/)\.env(\.|$)/, /(^|\/)\.git\//, /(^|\/)id_(rsa|ed25519)/, /\.pem$/];
type DenyKey = { [K in keyof Messages]: Messages[K] extends string ? K : never }[keyof Messages];
const BASH_DENY: [RegExp, DenyKey][] = [
  [/\bgit\s+push\b/, 'denyGitPush'],
  [/\bsudo\b/, 'denySudo'],
  [/\brm\s+-[a-z]*r[a-z]*\s+(-[a-z]+\s+)*(\/|~|\$HOME)(\s|$)/i, 'denyRmRoot'],
  [/\b(curl|wget)\b[^|;&]*\|\s*(ba|z)?sh\b/, 'denyPipeToShell'],
  [/\bgit\s+worktree\b/, 'denyWorktree'],
];
const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
export const fileWriters = (): string[] => [...WRITE_TOOLS];

export const isolated = (project: { isolation: string }) => project.isolation !== 'off';
export const allowedHosts = (project: { hosts: string }): string[] => readJson(project.hosts, listOf(z.string()), []);
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1'];
const PRIVATE_PLACES = ['.ssh', '.aws', '.gnupg', '.netrc', '.npmrc', join('.config', 'gh')];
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
const hostVerdict = (host: string, hosts: string[]): GuardVerdict => (hostAllowed(host, hosts) ? { allow: true } : { allow: false, reason: m().denyHost(host) });

export function browserOrigins(hosts: string[]): string[] {
  const named = hosts.map((rule) => rule.replace(/^\*\./, ''));
  return [...LOCAL_HOSTS.filter((h) => !h.includes(':')), ...named].flatMap((h) => [`http://${h}:*`, `https://${h}:*`]);
}

export function hostAllowed(host: string, allowed: string[]): boolean {
  const name = host.toLowerCase().replace(/:\d+$/, '');
  if (LOCAL_HOSTS.includes(name)) return true;
  return allowed.some((rule) => (rule.startsWith('*.') ? name.endsWith(rule.slice(1)) : name === rule));
}

export function realOf(path: string): string {
  const missing: string[] = [];
  let at = resolve(path);
  while (!existsSync(at) && dirname(at) !== at) { missing.unshift(basename(at)); at = dirname(at); }
  return join(realpathSync(at), ...missing);
}
const KEPT_SECRET = ['duckdock.db', 'duckdock.db-wal', 'duckdock.db-shm', 'local.key', 'backups'];
const inside = (path: string, folder: string) => path === folder || path.startsWith(folder + sep);
function childrenOf(folder: string): string[] {
  try { return readdirSync(folder).map((name) => join(folder, name)); } catch { return []; }
}
export function hiddenAround(home: string, kept: string[]): string[] {
  const paths = kept.map((one) => resolve(one)).filter((one) => inside(one, resolve(home)));
  const hidden = new Set(KEPT_SECRET.map((name) => join(resolve(home), name)));
  const walk = (folder: string) => {
    for (const child of childrenOf(folder)) {
      if (paths.some((one) => one === child)) continue;
      if (paths.some((one) => inside(one, child))) walk(child); else hidden.add(child);
    }
  };
  walk(resolve(home));
  for (const one of paths) hidden.delete(one);
  return [...hidden];
}

export function isolationOf(place: { worktree: string; repo: string; home: string; scratch: string; readOnly: boolean }): Isolation {
  const store = gitDirOf(place.repo);
  return {
    write: place.readOnly ? [place.scratch] : [place.worktree, store, place.scratch],
    denyWrite: [join(store, GIT_HOOKS), join(store, GIT_CONFIG), ...(place.readOnly ? [place.worktree] : [])],
    denyRead: [...hiddenAround(place.home, [place.worktree, place.scratch]), ...PRIVATE_PLACES.map((name) => join(homedir(), name))],
    read: [place.worktree, store],
  };
}

export interface Guarded { cwd: string; readOnly: boolean; hosts: string[] | null }
export function guard(at: Guarded, tool: string, input: Record<string, unknown>): GuardVerdict {
  const { cwd, readOnly } = at;
  const web = webVerdict(tool, input, at.hosts);
  if (web) return web;
  if (tool === NETWORK_ASK) return { allow: true };
  if (WRITE_TOOLS.has(tool)) {
    if (readOnly) return { allow: false, reason: m().denyReadOnlyWrite };
    const raw = String(input.file_path ?? input.notebook_path ?? '');
    const root = realOf(cwd);
    const abs = realOf(resolve(cwd, raw));
    if (!inside(abs, root)) return { allow: false, reason: m().denyOutsideWorktree(raw) };
    const rel = abs.slice(root.length + 1);
    if (PROTECTED.some((re) => re.test(rel))) return { allow: false, reason: m().denyProtectedPath(rel) };
  }
  if (tool === 'Bash') {
    const cmd = String(input.command ?? '');
    for (const [re, key] of BASH_DENY) if (re.test(cmd)) return { allow: false, reason: m()[key] };
  }
  return { allow: true };
}

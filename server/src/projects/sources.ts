import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, normalize, resolve, sep } from 'node:path';
import { z } from 'zod';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { asDuckDock, gitWith } from '../platform/gitRun.js';
import { listOf, readJson } from '../platform/stored.js';
import { m } from '../platform/i18n.js';
import { isShadowed } from '../platform/shadow.js';
import type { RecentRepo } from './starters.shared.js';
import { MAX_CONTEXT_MIB } from './contextFiles.shared.js';

const MAX_OUTPUT_BYTES = 8_388_608;
const REPO_LIST_TIMEOUT_MS = 30_000;
const CLONE_TIMEOUT_MS = 600_000;
const PICK_TIMEOUT_MS = 600_000;
const PICK_CANCELLED = '(-128)';
const PLACES = ['Desktop', 'Documents', 'Downloads', 'Projects', 'projects', 'localprojects', 'code', 'src', 'dev'];
const TEST_RUN = 'test';
const NO_DIALOGS = 'DUCKDOCK_NO_DIALOGS';
const PICK_ANSWER = 'DUCKDOCK_PICK_ANSWER';
const HEADLESS_MARKS = ['CI', 'SSH_CONNECTION', 'SSH_TTY'];
export const dialogsBarred = () => process.env.NODE_ENV === TEST_RUN || Boolean(process.env[NO_DIALOGS]) || HEADLESS_MARKS.some((mark) => Boolean(process.env[mark]));
const stubbedPick = () => (dialogsBarred() ? process.env[PICK_ANSWER] : undefined);
export const picksNatively = () => stubbedPick() !== undefined || (process.platform === 'darwin' && !dialogsBarred());

const run = (cmd: string, args: string[], timeout = 20000, extra: Record<string, string> = {}) => new Promise<string>((ok, bad) =>
  execFile(cmd, args, { timeout, maxBuffer: MAX_OUTPUT_BYTES, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...extra } }, (err, stdout, stderr) => (err ? bad(new Error(stderr.trim().split('\n').at(-1) || err.message)) : ok(stdout))));

export async function pickFolder(from: string | undefined, prompt: string): Promise<{ path: string | null }> {
  const stubbed = stubbedPick();
  if (stubbed !== undefined) return { path: stubbed ? resolve(stubbed) : null };
  const start = from && existsSync(from) ? from : homedir();
  const script = ['tell me to activate', `POSIX path of (choose folder with prompt ${JSON.stringify(prompt)} default location POSIX file ${JSON.stringify(start)})`];
  try {
    const out = await run('osascript', script.flatMap((line) => ['-e', line]), PICK_TIMEOUT_MS);
    return { path: resolve(out.trim()) };
  } catch (e) {
    if (e instanceof Error && e.message.includes(PICK_CANCELLED)) return { path: null };
    throw e;
  }
}

export function browse(path: string | undefined) {
  const at = resolve(path?.trim() || homedir());
  if (!existsSync(at)) throw new Error(m().folderNotFound(at));
  const dirs = readdirSync(at, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules')
    .map((e) => ({ name: e.name, path: join(at, e.name), repo: existsSync(join(at, e.name, '.git')) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const home = homedir();
  const places = [{ name: '~', path: home }, ...PLACES.map((name) => ({ name, path: join(home, name) })).filter((p) => existsSync(p.path))];
  return { path: at, parent: dirname(at) === at ? null : dirname(at), repo: existsSync(join(at, '.git')), dirs, places };
}

const MAX_RECENT = 5;
const GIT_MARKS = ['.git/index', '.git/HEAD', '.git'];
const lastChange = (repo: string) => Math.max(0, ...GIT_MARKS.map((mark) => join(repo, mark)).filter((path) => existsSync(path)).map((path) => statSync(path).mtimeMs));
const CLOSED_TO_US = new Set(['EPERM', 'EACCES']);
function entriesWeMayRead(at: string) {
  try { return readdirSync(at, { withFileTypes: true }); }
  catch (e) { if (e instanceof Error && 'code' in e && CLOSED_TO_US.has(String(e.code))) return []; throw e; }
}
const shownDirs = (at: string) => (existsSync(at) ? entriesWeMayRead(at).filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules').map((e) => join(at, e.name)) : []);

export function recentRepos(home: string): RecentRepo[] {
  const roots = [home, ...PLACES.map((name) => join(home, name))];
  const found = new Set(roots.flatMap(shownDirs).filter((path) => existsSync(join(path, '.git')) && !resolve(path).startsWith(DUCKDOCK_HOME + sep)));
  return [...found].map((path) => ({ name: path.split(sep).pop() ?? path, path, shown: path.startsWith(home + sep) ? `~${path.slice(home.length)}` : path, changed: Math.round(lastChange(path)) })).sort((a, b) => b.changed - a.changed).slice(0, MAX_RECENT);
}

const listedRepo = z.object({ nameWithOwner: z.string(), description: z.string().nullable(), isPrivate: z.boolean(), pushedAt: z.string() });
export interface GithubRepo { name: string; description: string; private: boolean; updated: string }
export async function github(): Promise<{ installed: boolean; signedIn: boolean; user: string; repos: GithubRepo[] }> {
  const installed = await run('gh', ['--version']).then(() => true, () => false);
  if (!installed) return { installed, signedIn: false, user: '', repos: [] };
  const user = (await run('gh', ['api', 'user', '--jq', '.login']).catch(() => '')).trim();
  if (!user) return { installed, signedIn: false, user, repos: [] };
  const raw = await run('gh', ['repo', 'list', '--limit', '100', '--json', 'nameWithOwner,description,isPrivate,pushedAt'], REPO_LIST_TIMEOUT_MS);
  const repos = readJson(raw, listOf(listedRepo), [])
    .map((r) => ({ name: r.nameWithOwner, description: r.description ?? '', private: r.isPrivate, updated: r.pushedAt }));
  return { installed, signedIn: true, user, repos };
}

const GITHUB_SLUG = /^[\w.-]+\/[\w.-]+$/;
export async function clone(source: string, access: Record<string, string> = {}): Promise<string> {
  const from = source.trim();
  const name = from.replace(/\.git$/, '').split(/[/:]/).filter(Boolean).pop()?.replace(/[^\w.-]/g, '');
  if (!name || from.startsWith('-')) throw new Error(m().cloneBadSource);
  const root = join(DUCKDOCK_HOME, 'repos');
  mkdirSync(root, { recursive: true });
  let target = join(root, name);
  for (let i = 2; existsSync(target); i++) target = join(root, `${name}-${i}`);
  try {
    if (GITHUB_SLUG.test(from)) await run('gh', ['repo', 'clone', from, target], CLONE_TIMEOUT_MS);
    else await run('git', ['clone', '--', from, target], CLONE_TIMEOUT_MS, access);
  } catch (e) { throw new Error(m().cloneFailed(e instanceof Error ? e.message : String(e))); }
  return target;
}

export const WORKSPACES = join(DUCKDOCK_HOME, 'workspaces');
const WORKSPACE_NAME = 'workspace';
export const WORKSPACE_KINDS = ['repo', 'folder', 'own'] as const;
export function workspaceKind(repo: string): (typeof WORKSPACE_KINDS)[number] {
  if (isShadowed(repo)) return 'folder';
  return resolve(repo).startsWith(WORKSPACES + sep) ? 'own' : 'repo';
}

export async function ownWorkspace(name: string): Promise<string> {
  const slug = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || WORKSPACE_NAME;
  mkdirSync(WORKSPACES, { recursive: true });
  let target = join(WORKSPACES, slug);
  for (let i = 2; existsSync(target); i++) target = join(WORKSPACES, `${slug}-${i}`);
  mkdirSync(target);
  await initRepo(target);
  return target;
}

export async function initRepo(path: string) {
  if (!existsSync(path)) throw new Error(m().folderNotFound(path));
  const git = (...args: string[]) => run('git', ['-C', path, ...args]);
  if (!existsSync(join(path, '.git'))) await git('init', '-b', 'main');
  await git('rev-parse', '--verify', 'HEAD').catch(() => git('commit', '--allow-empty', '-m', 'Initial commit'));
}

export interface ContextFile { path: string; data: string }
const CONTEXT_COMMIT = 'Add the files the project started with';
const MIB = 1_048_576;
const MAX_CONTEXT_BYTES = MAX_CONTEXT_MIB * MIB;

function placeInside(folder: string, path: string): string {
  const relative = normalize(path.replace(/\\/g, '/')).replace(/^\/+/, '');
  const target = resolve(folder, relative);
  if (!relative || relative.startsWith('..') || !target.startsWith(folder + sep) || relative.split('/').includes('.git')) throw new Error(m().contextFileBadPath(path));
  return target;
}

export async function keepContextFiles(folder: string, files: ContextFile[]): Promise<void> {
  if (!files.length) return;
  const placed = files.map((file) => ({ target: placeInside(folder, file.path), bytes: Buffer.from(file.data, 'base64') }));
  if (placed.reduce((sum, one) => sum + one.bytes.byteLength, 0) > MAX_CONTEXT_BYTES) throw new Error(m().contextFilesTooLarge(MAX_CONTEXT_MIB));
  for (const { target, bytes } of placed) {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
  await gitWith(folder, asDuckDock, ['add', '--all']);
  await gitWith(folder, asDuckDock, ['commit', '--quiet', '-m', CONTEXT_COMMIT]);
}

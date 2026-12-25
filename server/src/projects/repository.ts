import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { branchesOf, git } from '../platform/git.js';
import { readJson } from '../platform/stored.js';
import type { StarterAsk } from './starters.shared.js';
import { workspaceKind } from './sources.js';

export interface Suggested { prepare: string; check: string; from: string; dev: string }
export interface RepositoryFacts {
  remote: { url: string; host: string } | null;
  default_branch: string;
  base_branch: string;
  ahead: number | null;
  behind: number | null;
  suggested: Suggested | null;
}

const ORIGIN = 'origin';
const FALLBACK_BRANCHES = ['main', 'master'];
const quiet = (cwd: string, ...args: string[]) => git(cwd, ...args).then((out) => out.trim(), () => '');

function shown(url: string): { url: string; host: string } {
  const ssh = /^[^@/]+@([^:/]+):(.+)$/.exec(url);
  if (ssh) return { url, host: ssh[1] ?? '' };
  try {
    const parsed = new URL(url);
    parsed.username = '';
    parsed.password = '';
    return { url: parsed.toString(), host: parsed.host };
  } catch { return { url, host: '' }; }
}

async function defaultBranch(repo: string, base: string): Promise<string> {
  const head = await quiet(repo, 'symbolic-ref', '--short', `refs/remotes/${ORIGIN}/HEAD`);
  if (head) return head.replace(`${ORIGIN}/`, '');
  const local = await branchesOf(repo).catch((): string[] => []);
  const configured = await quiet(repo, 'config', 'init.defaultBranch');
  return [configured, ...FALLBACK_BRANCHES].find((name) => name && local.includes(name)) ?? base;
}

async function apart(repo: string, branch: string): Promise<{ ahead: number | null; behind: number | null }> {
  const counted = await quiet(repo, 'rev-list', '--left-right', '--count', `${branch}...${ORIGIN}/${branch}`);
  const [ahead, behind] = counted.split(/\s+/).map(Number);
  return counted && ahead !== undefined && behind !== undefined ? { ahead, behind } : { ahead: null, behind: null };
}

const has = (repo: string, file: string) => existsSync(join(repo, file));
const text = (repo: string, file: string) => { try { return readFileSync(join(repo, file), 'utf8'); } catch { return ''; } };

const NODE_MANAGERS = [
  { lock: 'pnpm-lock.yaml', run: 'pnpm', prepare: 'pnpm install --frozen-lockfile' },
  { lock: 'yarn.lock', run: 'yarn', prepare: 'yarn install --frozen-lockfile' },
  { lock: 'bun.lock', run: 'bun run', prepare: 'bun install --frozen-lockfile' },
  { lock: 'bun.lockb', run: 'bun run', prepare: 'bun install --frozen-lockfile' },
  { lock: 'package-lock.json', run: 'npm run', prepare: 'npm ci' },
];
const WHOLE_CHECK = 'check';
const CHECK_SCRIPTS = ['typecheck', 'lint', 'test'];
const APP_SCRIPTS = ['dev', 'start'];
const manifest = z.object({ scripts: z.record(z.string(), z.string()).catch({}) });

function ofNode(repo: string): Suggested | null {
  if (!has(repo, 'package.json')) return null;
  const manager = NODE_MANAGERS.find((x) => has(repo, x.lock));
  const scripts = readJson(text(repo, 'package.json'), manifest, { scripts: {} }).scripts;
  const run = manager?.run ?? 'npm run';
  const named = scripts[WHOLE_CHECK] ? [WHOLE_CHECK] : CHECK_SCRIPTS.filter((name) => scripts[name]);
  const app = APP_SCRIPTS.find((name) => scripts[name]);
  return { prepare: manager?.prepare ?? '', check: named.map((name) => `${run} ${name}`).join(' && '), from: manager?.lock ?? 'package.json', dev: app ? `${run} ${app}` : '' };
}

const PYTHON_MANAGERS = [
  { lock: 'uv.lock', prepare: 'uv sync', check: 'uv run pytest' },
  { lock: 'poetry.lock', prepare: 'poetry install', check: 'poetry run pytest' },
];
function ofPython(repo: string): Suggested | null {
  const manager = PYTHON_MANAGERS.find((x) => has(repo, x.lock));
  if (manager) return { prepare: manager.prepare, check: manager.check, from: manager.lock, dev: '' };
  const tested = has(repo, 'pytest.ini') || text(repo, 'pyproject.toml').includes('[tool.pytest');
  return tested ? { prepare: '', check: 'python -m pytest', from: has(repo, 'pytest.ini') ? 'pytest.ini' : 'pyproject.toml', dev: '' } : null;
}

const MAKE_TARGETS = ['check', 'test'];
function ofMake(repo: string): Suggested | null {
  const rules = text(repo, 'Makefile');
  const target = MAKE_TARGETS.find((name) => new RegExp(`^${name}:`, 'm').test(rules));
  return target ? { prepare: '', check: `make ${target}`, from: 'Makefile', dev: '' } : null;
}

const KINDS: ((repo: string) => Suggested | null)[] = [
  ofNode,
  (repo) => (has(repo, 'Cargo.toml') ? { prepare: 'cargo fetch', check: 'cargo test', from: 'Cargo.toml', dev: 'cargo run' } : null),
  (repo) => (has(repo, 'go.mod') ? { prepare: 'go mod download', check: 'go vet ./... && go test ./...', from: 'go.mod', dev: 'go run .' } : null),
  ofPython,
  ofMake,
];

export function suggestedCommands(repo: string): Suggested | null {
  const found = KINDS.map((kind) => kind(repo)).filter((s): s is Suggested => s !== null);
  return found.find((s) => s.check) ?? found[0] ?? null;
}

const MAX_STARTERS = 4;
const RULE_FILES = ['AGENTS.md', 'CLAUDE.md'];
const README_FILES = ['README.md', 'README', 'readme.md', 'README.rst', 'README.txt'];
const CI_PLACES = ['.github/workflows', '.gitlab-ci.yml', '.circleci', 'azure-pipelines.yml', 'Jenkinsfile', 'bitbucket-pipelines.yml', '.buildkite'];
const UNSHOWN_FOLDERS = new Set(['node_modules', 'dist', 'build', 'target', 'vendor']);
const SHOWN_FOLDERS = 3;
const GIT_FOLDER = '.git';

const topFolders = (repo: string): string[] => readdirSync(repo, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !UNSHOWN_FOLDERS.has(entry.name))
  .map((entry) => entry.name)
  .sort()
  .slice(0, SHOWN_FOLDERS);

export async function startersOf(repo: string): Promise<StarterAsk[]> {
  const empty = !existsSync(repo) || readdirSync(repo).every((name) => name === GIT_FOLDER);
  if (empty) return [{ kind: 'plan', detail: '' }];
  if (workspaceKind(repo) === 'own') return [];
  const check = suggestedCommands(repo)?.check ?? '';
  const last = await quiet(repo, 'log', '-1', '--format=%s');
  const wanted: (StarterAsk | null)[] = [
    RULE_FILES.some((file) => has(repo, file)) ? null : { kind: 'agents', detail: '' },
    check ? { kind: 'tests', detail: check } : null,
    { kind: 'explain', detail: topFolders(repo).join(', ') },
    last ? { kind: 'commit', detail: last } : null,
    check && !CI_PLACES.some((place) => has(repo, place)) ? { kind: 'ci', detail: check } : null,
    README_FILES.some((file) => has(repo, file)) ? null : { kind: 'readme', detail: '' },
  ];
  return wanted.filter((ask): ask is StarterAsk => ask !== null).slice(0, MAX_STARTERS);
}

export async function repositoryFacts(repo: string, base: string): Promise<RepositoryFacts> {
  const url = await quiet(repo, 'remote', 'get-url', ORIGIN);
  return {
    remote: url ? shown(url) : null,
    default_branch: await defaultBranch(repo, base),
    base_branch: base,
    ...(url ? await apart(repo, base) : { ahead: null, behind: null }),
    suggested: suggestedCommands(repo),
  };
}

import { m } from '../platform/i18n.js';
import type { DenyKey } from './commandFloor.js';
import { opaqueCommand } from './commandKinds.js';
import { commandAllowedBy, commandMatches, editMatches, NO_PLACE, type CommandMatch, type Place } from './commandMatch.js';
import { quietTarget, walk, writesTo } from './shellCalls.js';

export { opaqueCommand } from './commandKinds.js';
export { commandMatches, editMatches, type CommandMatch, type Place } from './commandMatch.js';

export type Effect3 = 'allow' | 'ask' | 'deny';
export const CATALOGUE_CATEGORIES = ['files', 'git', 'secrets', 'network', 'publish', 'database', 'system', 'privilege', 'ci', 'cloud'] as const;
export type CatalogueCategory = (typeof CATALOGUE_CATEGORIES)[number];
export const RISK_CATEGORIES_TRUSTED: CatalogueCategory[] = ['publish', 'cloud', 'database'];
export interface CatalogueEntry { id: string; category: CatalogueCategory; match: CommandMatch; inBox: Effect3; outside: Effect3; risk: DenyKey; remember: boolean }
export interface EditEntry { id: string; category: CatalogueCategory; globs: string[]; inBox: Effect3; outside: Effect3; risk: DenyKey; remember: boolean }
export interface CatalogueHit { id: string; category: CatalogueCategory; effect: 'ask' | 'deny'; risk: string; remember: boolean }

const GIT = ['git'];
const PACKAGE_MANAGERS = ['npm', 'pnpm', 'yarn', 'bun'];
const DB_CLIENTS = ['psql', 'mysql', 'mariadb', 'sqlite3', 'mongosh', 'mongo', 'cockroach', 'clickhouse-client', 'duckdb', 'sqlcmd'];
const DROPS = ['drop table', 'drop database', 'drop schema', 'drop index', 'drop view', 'drop collection', 'drop user', 'drop role', 'truncate', 'dropDatabase(', '.drop()', 'deleteMany({})'];
export const SECRET_READERS = ['cat', 'less', 'more', 'head', 'tail', 'bat', 'nl', 'strings', 'xxd', 'od', 'hexdump', 'base64', 'cp', 'scp', 'rsync', 'grep', 'rg', 'tar', 'zip'];
const NETWORK_SENDERS = ['curl', 'wget', 'nc', 'ncat', 'netcat', 'socat', 'scp', 'ssh', 'http', 'xh'];
const CLOUD_TOOLS = ['aws', 'gcloud', 'gsutil', 'az', 'doctl', 'flyctl', 'fly', 'vercel', 'netlify', 'heroku', 'stripe', 'railway'];
const SYSTEM_TOOLS = ['pkill', 'killall', 'launchctl', 'systemctl', 'service', 'pmset', 'networksetup', 'csrutil', 'spctl', 'nvram'];
const RECURSIVE = ['-r', '-R', '--recursive'];
const FORCE_PUSH = ['--force', '-f', '--force-with-lease', '--force-if-includes', '--mirror', '--delete', '-d'];

type Shape = Omit<CatalogueEntry, 'match'>;
const ASK_BOTH = { inBox: 'ask', outside: 'ask' } as const;
const ASK_OUTSIDE = { inBox: 'allow', outside: 'ask' } as const;
const PUSH_GUARDED = { inBox: 'deny', outside: 'ask' } as const;
const FORCE_PUSH_ENTRY: Shape = { id: 'git-force-push', category: 'git', ...PUSH_GUARDED, risk: 'riskGitForcePush', remember: false };
const HISTORY: Shape = { id: 'git-history', category: 'git', ...ASK_OUTSIDE, risk: 'riskGitHistory', remember: true };
const PUBLISH: Shape = { id: 'publish', category: 'publish', ...ASK_BOTH, risk: 'riskPublish', remember: false };
const DATABASE: Shape = { id: 'database-drop', category: 'database', ...ASK_BOTH, risk: 'riskDatabaseDrop', remember: false };
const CLOUD: Shape = { id: 'cloud', category: 'cloud', ...ASK_BOTH, risk: 'riskCloud', remember: false };
const SYSTEM: Shape = { id: 'system-change', category: 'system', ...ASK_BOTH, risk: 'riskSystemChange', remember: true };
const TOKEN: Shape = { id: 'cli-token', category: 'secrets', ...ASK_BOTH, risk: 'riskCliToken', remember: false };
const UPLOAD: Shape = { id: 'upload', category: 'network', ...ASK_BOTH, risk: 'riskUpload', remember: true };
const REMOTE: Shape = { id: 'remote-copy', category: 'network', ...ASK_BOTH, risk: 'riskRemoteCopy', remember: true };
const SOCKET: Shape = { id: 'raw-socket', category: 'network', ...ASK_BOTH, risk: 'riskRawSocket', remember: true };

export const CATALOGUE: CatalogueEntry[] = [
  { ...FORCE_PUSH_ENTRY, match: { programs: GIT, words: [['push']], flags: FORCE_PUSH } },
  { ...FORCE_PUSH_ENTRY, match: { programs: GIT, words: [['push'], ['+*']] } },
  { ...FORCE_PUSH_ENTRY, match: { programs: GIT, words: [['push'], ['*'], ['+*']] } },
  { id: 'git-push', category: 'git', ...PUSH_GUARDED, risk: 'riskGitPush', remember: true, match: { programs: GIT, words: [['push']] } },
  { ...HISTORY, match: { programs: GIT, words: [['reset']], flags: ['--hard'] } },
  { ...HISTORY, match: { programs: GIT, words: [['clean']], flags: ['-f', '--force'] } },
  { ...HISTORY, match: { programs: GIT, words: [['branch']], flags: ['-D'] } },
  { ...HISTORY, match: { programs: GIT, words: [['update-ref', 'filter-branch', 'filter-repo']] } },
  { ...HISTORY, match: { programs: GIT, words: [['reflog'], ['expire', 'delete']] } },
  { ...HISTORY, match: { programs: GIT, words: [['gc']], flags: ['--prune'], values: ['now', 'all'] } },
  { ...HISTORY, match: { programs: GIT, words: [['stash'], ['clear', 'drop']] } },
  { ...PUBLISH, match: { programs: PACKAGE_MANAGERS, words: [['publish', 'unpublish', 'deprecate']] } },
  { ...PUBLISH, match: { programs: ['yarn'], words: [['npm'], ['publish']] } },
  { ...PUBLISH, match: { programs: ['cargo'], words: [['publish', 'yank']] } },
  { ...PUBLISH, match: { programs: ['twine'], words: [['upload']] } },
  { ...PUBLISH, match: { programs: ['gem'], words: [['push', 'yank']] } },
  { ...PUBLISH, match: { programs: ['docker', 'podman'], words: [['push']] } },
  { ...PUBLISH, match: { programs: ['poetry', 'uv', 'flit', 'hatch', 'vsce', 'ovsx'], words: [['publish']] } },
  { ...PUBLISH, match: { programs: ['gh'], words: [['release'], ['create', 'upload']] } },
  { ...DATABASE, match: { programs: DB_CLIENTS, text: DROPS } },
  { ...DATABASE, match: { programs: DB_CLIENTS, text: ['delete from'], textWithout: ['where'] } },
  { ...DATABASE, match: { programs: ['dropdb', 'dropuser'] } },
  { ...DATABASE, match: { programs: ['prisma'], words: [['migrate'], ['reset']] } },
  { ...DATABASE, match: { programs: ['prisma'], flags: ['--force-reset'] } },
  { ...DATABASE, match: { programs: ['rails', 'rake'], words: [['db:drop', 'db:reset', 'db:purge']] } },
  { ...DATABASE, match: { programs: ['redis-cli'], words: [['flushall', 'flushdb', 'FLUSHALL', 'FLUSHDB']] } },
  { ...CLOUD, match: { programs: CLOUD_TOOLS } },
  { ...CLOUD, match: { programs: ['terraform', 'tofu'], words: [['apply', 'destroy', 'import']] } },
  { ...CLOUD, match: { programs: ['pulumi'], words: [['up', 'update', 'destroy']] } },
  { ...CLOUD, match: { programs: ['kubectl'], words: [['delete', 'apply', 'replace', 'scale', 'drain', 'patch', 'rollout', 'create', 'edit', 'set', 'cordon']] } },
  { ...CLOUD, match: { programs: ['helm'], words: [['install', 'upgrade', 'uninstall', 'delete', 'rollback']] } },
  { ...CLOUD, match: { programs: ['wrangler', 'firebase'], words: [['deploy', 'publish', 'delete']] } },
  { ...SYSTEM, match: { programs: SYSTEM_TOOLS } },
  { ...SYSTEM, match: { programs: ['crontab'], flags: ['-r'] } },
  { ...SYSTEM, match: { programs: ['defaults'], words: [['write', 'delete']] } },
  { ...SYSTEM, match: { programs: ['scutil'], flags: ['--set'] } },
  { id: 'secret-file', category: 'secrets', ...ASK_OUTSIDE, risk: 'riskSecretRead', remember: false, match: { programs: SECRET_READERS, target: 'secret' } },
  { ...TOKEN, match: { programs: ['gh'], words: [['auth'], ['token']] } },
  { ...TOKEN, match: { programs: ['gh'], words: [['auth']], flags: ['--show-token', '-t'] } },
  { id: 'environment-out', category: 'secrets', ...ASK_BOTH, risk: 'riskEnvironmentOut', remember: false, match: { programs: ['printenv', 'env'], pipedTo: NETWORK_SENDERS } },
  { ...UPLOAD, match: { programs: ['curl'], flags: ['-d', '--data', '--data-binary', '--data-urlencode', '-F', '--form', '--json'], values: ['@*', '*=@*'] } },
  { ...UPLOAD, match: { programs: ['curl'], flags: ['-T', '--upload-file'] } },
  { ...UPLOAD, match: { programs: ['wget'], flags: ['--post-file', '--body-file'] } },
  { ...REMOTE, match: { programs: ['scp', 'rsync'], target: 'remote' } },
  { ...REMOTE, match: { programs: ['sftp'] } },
  { ...SOCKET, match: { programs: ['nc', 'ncat', 'netcat', 'socat', 'telnet'] } },
  { ...SOCKET, match: { programs: ['*'], target: 'socket' } },
  { id: 'chmod-recursive', category: 'privilege', ...ASK_OUTSIDE, risk: 'riskPermissionsRecursive', remember: true, match: { programs: ['chmod', 'chown', 'chgrp'], flags: ['-R', '--recursive'] } },
  { id: 'rm-outside', category: 'files', ...ASK_OUTSIDE, risk: 'riskDeleteOutside', remember: true, match: { programs: ['rm'], flags: RECURSIVE, target: 'outside' } },
];

export const EDIT_CATALOGUE: EditEntry[] = [
  { id: 'ci-edit', category: 'ci', ...ASK_BOTH, risk: 'riskCiEdit', remember: true, globs: ['.github/workflows/**', '.gitlab-ci.yml', '.circleci/**', 'Jenkinsfile', '**/Jenkinsfile', '.git/hooks/**', '.buildkite/**', 'azure-pipelines.yml', '.drone.yml', 'bitbucket-pipelines.yml'] },
];

const READ_PROGRAMS = [
  'ls', 'cat', 'head', 'tail', 'wc', 'grep', 'pwd', 'echo', 'printf', 'which', 'stat', 'du', 'df', 'cut',
  'jq', 'basename', 'dirname', 'realpath', 'readlink', 'cd', 'true', 'false', 'test', 'whoami', 'uname', 'diff', 'cmp', 'nl',
  'column', 'type',
];
const PLAIN_SETTINGS = ['LANG', 'LANGUAGE', 'LC_ALL', 'LC_COLLATE', 'LC_CTYPE', 'LC_MESSAGES', 'LC_NUMERIC', 'LC_TIME', 'TZ', 'NO_COLOR', 'FORCE_COLOR', 'CLICOLOR', 'COLUMNS', 'TERM'];
const GIT_GLOBAL_RUNNERS = ['-c', '--config-env', '--exec-path', '-p', '--paginate'];
const GIT_RUNS_OR_WRITES = ['-c', '--config-env', '--exec-path', '--output', '--ext-diff', '--textconv', '--filters', '--exec', '--open-files-in-pager', '-O'];
const BRANCH_CHANGES = ['-d', '-D', '-m', '-M', '-c', '-C', '-u', '-f', '--delete', '--move', '--copy', '--force', '--set-upstream-to', '--unset-upstream', '--edit-description'];
const readOnly = (match: CommandMatch): CommandMatch => ({ ...match, settings: PLAIN_SETTINGS, ...(match.programs.some((one) => GIT.includes(one)) ? { globalWithout: GIT_GLOBAL_RUNNERS } : {}) });
export const READ_ONLY_COMMANDS: CommandMatch[] = [
  ...READ_PROGRAMS.map((program): CommandMatch => ({ programs: [program] })),
  { programs: ['sort'], without: ['-o', '--output', '--compress-program', '-T', '--temporary-directory'] },
  { programs: ['rg'], without: ['--pre', '--pre-glob', '--hostname-bin', '--search-zip', '-z'] },
  { programs: ['tree'], without: ['-o'] },
  { programs: ['uniq'], noOperands: true },
  { programs: ['sed'], words: [['-n', '--quiet', '--silent']], printsLines: true, without: ['-i', '--in-place', '-e', '--expression', '-f', '--file'] },
  { programs: ['file'], without: ['-C', '--compile'] },
  { programs: ['date'], without: ['-s', '--set'] },
  { programs: ['find'], without: ['-delete', '-exec', '-execdir', '-ok', '-okdir', '-fprint', '-fprint0', '-fprintf', '-fls'] },
  { programs: GIT, words: [['status', 'log', 'diff', 'show', 'rev-parse', 'ls-files', 'blame', 'describe', 'shortlog', 'grep', 'cat-file', 'ls-tree']], without: GIT_RUNS_OR_WRITES },
  { programs: GIT, words: [['branch']], without: BRANCH_CHANGES, noOperands: true },
  { programs: GIT, words: [['remote']], noOperands: true },
  { programs: GIT, words: [['tag']], noOperands: true },
  { programs: GIT, words: [['reflog']], noOperands: true },
  { programs: GIT, words: [['stash', 'reflog'], ['list', 'show']] },
].map(readOnly);

const effectOf = (shape: Shape, boxed: boolean): Effect3 => (boxed ? shape.inBox : shape.outside);
const rank = (hit: CatalogueHit) => (hit.effect === 'deny' ? 2 : 0) + (hit.remember ? 0 : 1);
const stronger = (one: CatalogueHit | null, other: CatalogueHit) => (!one || rank(other) > rank(one) ? other : one);
function hitOf(shape: Shape, boxed: boolean): CatalogueHit | null {
  const effect = effectOf(shape, boxed);
  return effect === 'allow' ? null : { id: shape.id, category: shape.category, effect, risk: m()[shape.risk], remember: shape.remember };
}

export function commandHit(command: string, boxed: boolean, place: Place = NO_PLACE, entries: CatalogueEntry[] = CATALOGUE): CatalogueHit | null {
  let best: CatalogueHit | null = null;
  for (const entry of entries) {
    const hit = hitOf(entry, boxed);
    if (hit && (!best || rank(hit) > rank(best)) && commandMatches(entry.match, command, place)) best = stronger(best, hit);
  }
  return best;
}

export function editHit(path: string, boxed: boolean, entries: EditEntry[] = EDIT_CATALOGUE): CatalogueHit | null {
  const entry = entries.find((one) => hitOf(one, boxed) !== null && editMatches(one.globs, path));
  return entry ? hitOf(entry, boxed) : null;
}

const writesFiles = (command: string) => (walk(command)?.pieces ?? []).some((piece) => { const target = writesTo(piece); return target !== null && !quietTarget(target); });
export const readOnlyCommand = (command: string): boolean => !opaqueCommand(command) && !writesFiles(command) && commandAllowedBy(READ_ONLY_COMMANDS, command, NO_PLACE);

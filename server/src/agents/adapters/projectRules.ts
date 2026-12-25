import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileInside } from '../../platform/fileInside.js';
import { m } from '../../platform/i18n.js';
import { real } from './duckdock/scope.js';
import { shellPieces } from '../../platform/shellWords.js';
import { git, gitBytes } from '../../platform/gitRun.js';
import type { KnowledgeGiven, NearKnowledge } from './types.js';

export const MAX_RULES_BYTES = 40_000;
const BYTES_PER_KB = 1000;
const BROKEN_TAIL = /�+$/;
export const CLAUDE_RULES = 'CLAUDE.md';
export const AGENT_RULES = 'AGENTS.md';
export const CLAUDE_FOLDER_AGENT_RULES = join('.claude', AGENT_RULES);
const REPOSITORY_MARK = '.git';

export const kbOf = (bytes: number): number => Math.round(bytes / BYTES_PER_KB);
const isFolder = (path: string) => existsSync(path) && statSync(path).isDirectory();

const cutText = (head: Buffer, size: number): string => `${head.toString('utf8').replace(BROKEN_TAIL, '')}\n\n${m().rulesTruncated(kbOf(size), kbOf(MAX_RULES_BYTES))}`;

export function readable(root: string, asked: string): string | null {
  const path = fileInside(root, asked);
  if (!path) return null;
  const size = statSync(path).size;
  if (size <= MAX_RULES_BYTES) return readFileSync(path, 'utf8');
  return cutText(readFileSync(path).subarray(0, MAX_RULES_BYTES), size);
}

export interface RulesFiles {
  text(root: string, asked: string): string | null;
  size(root: string, asked: string): number;
  names(root: string, folder: string): string[];
}

export const workingCopy: RulesFiles = {
  text: readable,
  size: (root, asked) => { const found = fileInside(root, asked); return found ? statSync(found).size : 0; },
  names: (_root, folder) => (isFolder(folder) ? readdirSync(folder) : []),
};

interface Watched { paths: string[]; ignored: boolean }
const RULES_NAMES = [AGENT_RULES, CLAUDE_RULES];
export const isRulesPath = (path: string): boolean => RULES_NAMES.includes(basename(path));
const RULES_PATHSPECS: Watched = { paths: RULES_NAMES.map((name) => `:(glob)**/${name}`), ignored: false };

const BATCH_LINE = 0x0a;
const OBJECT_HEADER = 3;
const BLOB = 'blob';
const NOT_FOLLOWED = new Set(['dangling', 'loop', 'symlink', 'notdir']);
function blobsOf(out: Uint8Array, paths: string[]): Map<string, Buffer> {
  const bytes = Buffer.from(out);
  const found = new Map<string, Buffer>();
  let at = 0;
  for (const path of paths) {
    const end = bytes.indexOf(BATCH_LINE, at);
    if (end < 0) break;
    const header = bytes.subarray(at, end).toString('utf8').split(' ');
    at = end + 1;
    const sized = header.length === OBJECT_HEADER ? header[2] : NOT_FOLLOWED.has(header[0] ?? '') ? header[1] : undefined;
    if (sized === undefined) continue;
    const size = Number(sized);
    if (header.length === OBJECT_HEADER && header[1] === BLOB) found.set(path, bytes.subarray(at, at + size));
    at += size + 1;
  }
  return found;
}

const treePath = (root: string, asked: string): string | null => {
  const path = relative(root, resolve(asked));
  return path.startsWith('..') || isAbsolute(path) ? null : path.split(sep).join('/');
};

export async function filesAt(cwd: string, commit: string, wanted: (path: string) => boolean): Promise<RulesFiles> {
  const paths = (await git(cwd, 'ls-tree', '-r', '-z', '--name-only', '--full-tree', commit)).split('\0').filter((path) => path && wanted(path));
  const asked = paths.map((path) => `${commit}:${path}\n`).join('');
  const blobs = paths.length ? blobsOf(await gitBytes(cwd, ['cat-file', '--batch', '--follow-symlinks'], asked), paths) : new Map<string, Buffer>();
  const blobAt = (root: string, file: string) => { const path = treePath(root, file); return path === null ? undefined : blobs.get(path); };
  return {
    text: (root, file) => {
      const blob = blobAt(root, file);
      if (!blob) return null;
      return blob.length <= MAX_RULES_BYTES ? blob.toString('utf8') : cutText(blob.subarray(0, MAX_RULES_BYTES), blob.length);
    },
    size: (root, file) => blobAt(root, file)?.length ?? 0,
    names: (root, folder) => {
      const under = treePath(root, folder);
      if (under === null) return [];
      const prefix = under ? `${under}/` : '';
      return [...blobs.keys()].filter((path) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/')).map((path) => path.slice(prefix.length));
    },
  };
}

export const agentRulesFile = (cwd: string, files: RulesFiles = workingCopy): string => (files.text(cwd, join(cwd, AGENT_RULES)) !== null ? AGENT_RULES : CLAUDE_FOLDER_AGENT_RULES);

export interface CutRules { file: string; kb: number; read_kb: number }
export function cutRules(cwd: string, files: RulesFiles = workingCopy): CutRules[] {
  return [agentRulesFile(cwd, files), CLAUDE_RULES].flatMap((file) => {
    const size = files.size(cwd, join(cwd, file));
    return size > MAX_RULES_BYTES ? [{ file, kb: kbOf(size), read_kb: kbOf(MAX_RULES_BYTES) }] : [];
  });
}

export const REPO_SETTINGS_ON = 'on';
export const trustsRepoSettings = (project: { repo_settings: string }): boolean => project.repo_settings === REPO_SETTINGS_ON;
const RUNTIME_SETTINGS: Watched = { paths: ['.claude', '.mcp.json'], ignored: true };
const STATUS_PATH_AT = 3;
export interface KeptFrom { folder: string; paths: string[] }
const bytesOf = (path: string): Buffer | null => (existsSync(path) && statSync(path).isFile() ? readFileSync(path) : null);
const sameFile = (one: string, other: string): boolean => { const mine = bytesOf(one); const theirs = bytesOf(other); return mine !== null && theirs !== null && mine.equals(theirs); };
const keptUnder = (kept: KeptFrom, path: string) => kept.paths.some((one) => path === one || path.startsWith(`${one}/`));
async function changedSince(cwd: string, base: string, { paths, ignored }: Watched, kept: KeptFrom): Promise<boolean> {
  try {
    const committed = await git(cwd, 'diff', '--name-only', `${base}...HEAD`, '--', ...paths);
    const open = (await git(cwd, 'status', '--porcelain', '--untracked-files=all', ...(ignored ? ['--ignored'] : []), '--', ...paths)).split('\n').filter(Boolean).map((line) => line.slice(STATUS_PATH_AT));
    const carried = (path: string) => keptUnder(kept, path) && sameFile(join(cwd, path), join(kept.folder, path));
    return Boolean(committed.trim()) || open.some((path) => !carried(path));
  } catch { return true; }
}
const NOTHING_KEPT = (cwd: string): KeptFrom => ({ folder: cwd, paths: [] });
export const repoSettingsChanged = (cwd: string, base: string, kept: KeptFrom = NOTHING_KEPT(cwd)): Promise<boolean> => changedSince(cwd, base, RUNTIME_SETTINGS, kept);
export const rulesChanged = (cwd: string, base: string, kept: KeptFrom = NOTHING_KEPT(cwd)): Promise<boolean> => changedSince(cwd, base, RULES_PATHSPECS, kept);
export const claudeSettingSources = (repoSettings: boolean): 'project'[] => (repoSettings ? ['project'] : []);
const importLine = (file: string) => new RegExp(`^[ \\t]*@${file.replace('.', '\\.')}[ \\t]*$`, 'gm');
const imports = (text: string, file: string): boolean => importLine(file).test(text);

export const READS_ITSELF = { nothing: 'nothing', claude: 'claude', agents: 'agents' } as const;
export type ReadsItself = (typeof READS_ITSELF)[keyof typeof READS_ITSELF];
export const claudeReads = (repoSettings: boolean): ReadsItself => (repoSettings ? READS_ITSELF.claude : READS_ITSELF.nothing);

export interface RulesFile { path: string; shown: string; folder: string; text: string }

const inside = (path: string, folder: string): boolean => path === folder || path.startsWith(folder + sep);

export function repositoryRoot(cwd: string): string {
  const start = real(cwd);
  for (let folder = start; ; folder = dirname(folder)) {
    if (existsSync(join(folder, REPOSITORY_MARK))) return folder;
    if (dirname(folder) === folder) return start;
  }
}

function foldersDown(root: string, to: string): string[] {
  if (!inside(to, root)) return [];
  const steps = relative(root, to).split(sep).filter(Boolean);
  return [root, ...steps.map((_, at) => join(root, ...steps.slice(0, at + 1)))];
}

function rulesIn(root: string, folder: string, reads: ReadsItself, files: RulesFiles): RulesFile[] {
  const agentsName = folder === root ? agentRulesFile(folder, files) : AGENT_RULES;
  const agents = files.text(root, join(folder, agentsName))?.trim() ?? '';
  const claudeText = files.text(root, join(folder, CLAUDE_RULES)) ?? '';
  const claude = claudeText.replace(importLine(AGENT_RULES), '').trim();
  const at = (name: string): RulesFile => {
    const path = join(folder, name);
    return { path, shown: relative(root, path), folder: relative(root, folder), text: name === CLAUDE_RULES ? claude : agents };
  };
  const agentsRead = agentsName === AGENT_RULES && (reads === READS_ITSELF.agents || (reads === READS_ITSELF.claude && imports(claudeText, AGENT_RULES)));
  const claudeRead = reads === READS_ITSELF.claude || imports(agents, CLAUDE_RULES);
  return [agents && !agentsRead ? at(agentsName) : null, claude && !claudeRead ? at(CLAUDE_RULES) : null].filter((file): file is RulesFile => file !== null);
}

export const rulesText = (file: RulesFile): string => (file.folder ? m().folderRulesFrom(file.shown, file.folder, file.text) : m().projectRulesFrom(file.shown, file.text));

export function rulesChain(cwd: string, reads: ReadsItself, files: RulesFiles = workingCopy): string {
  const root = repositoryRoot(cwd);
  return foldersDown(root, real(cwd)).flatMap((folder) => rulesIn(root, folder, reads, files)).map(rulesText).join('\n\n');
}

const PATH_KEYS = ['file_path', 'path', 'notebook_path'];
const PATCHED_FILE = /^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm;
const MAX_COMMAND_WORDS = 64;
const PATH_WORD = /^[^-$][^\s:]*\/|^[^-$][^\s:/]*\.[A-Za-z0-9]+$/;

const REDIRECT = /[<>]/;
const commandPaths = (command: string): string[] => shellPieces(command).flatMap((piece) => (REDIRECT.test(piece.lead) ? piece.argv : piece.argv.slice(1))).filter((word) => PATH_WORD.test(word)).slice(0, MAX_COMMAND_WORDS);

export function touchedPaths(input: Record<string, unknown>): string[] {
  const named = PATH_KEYS.flatMap((key) => { const value = input[key]; return typeof value === 'string' && value ? [value] : []; });
  const patch = typeof input.input === 'string' ? [...input.input.matchAll(PATCHED_FILE)].flatMap((found) => (found[1] ? [found[1].trim()] : [])) : [];
  const command = typeof input.command === 'string' ? commandPaths(input.command) : [];
  return [...named, ...patch, ...command];
}

export type NearRules = (paths: string[]) => RulesFile[];

export function nearRules(cwd: string, reads: ReadsItself, files: RulesFiles = workingCopy): NearRules {
  const start = real(cwd);
  const root = repositoryRoot(cwd);
  return (paths) => {
    const found = new Map<string, RulesFile>();
    for (const asked of paths) {
      const path = real(isAbsolute(asked) ? asked : resolve(start, asked));
      const folder = isFolder(path) ? path : dirname(path);
      for (const step of foldersDown(root, folder)) {
        if (inside(start, step)) continue;
        for (const file of rulesIn(root, step, reads, files)) found.set(file.path, file);
      }
    }
    return [...found.values()];
  };
}

export interface RulesGiven { touched(input: Record<string, unknown>): string; forget(): void }
export function nearRulesOnce(cwd: string, reads: ReadsItself, files: RulesFiles = workingCopy): RulesGiven {
  const near = nearRules(cwd, reads, files);
  const given = new Set<string>();
  return {
    touched: (input) => near(touchedPaths(input)).filter((file) => !given.has(file.path)).map((file) => { given.add(file.path); return rulesText(file); }).join('\n\n'),
    forget: () => given.clear(),
  };
}

export function knowledgeOnce(near: NearKnowledge | undefined): KnowledgeGiven {
  const given = new Set<string>();
  return {
    touched: (input) => (near ? near(touchedPaths(input), (key) => given.has(key)) : []).map((known) => { given.add(known.key); return known.text; }).join('\n\n'),
    forget: () => given.clear(),
  };
}

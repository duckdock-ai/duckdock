import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileInside } from '../../platform/fileInside.js';
import { m } from '../../platform/i18n.js';
import { real } from './duckdock/scope.js';
import { shellPieces } from '../../platform/shellWords.js';
import { git } from '../../platform/gitRun.js';
import type { KnowledgeGiven, NearKnowledge } from './types.js';

export const MAX_RULES_BYTES = 40_000;
const BYTES_PER_KB = 1000;
const BROKEN_TAIL = /�+$/;
export const CLAUDE_RULES = 'CLAUDE.md';
export const AGENT_RULES = 'AGENTS.md';
export const CLAUDE_FOLDER_AGENT_RULES = join('.claude', AGENT_RULES);
const REPOSITORY_MARK = '.git';

export const kbOf = (bytes: number): number => Math.round(bytes / BYTES_PER_KB);
const isFile = (root: string, path: string) => fileInside(root, path) !== null;
const isFolder = (path: string) => existsSync(path) && statSync(path).isDirectory();

export function readable(root: string, asked: string): string | null {
  const path = fileInside(root, asked);
  if (!path) return null;
  const size = statSync(path).size;
  if (size <= MAX_RULES_BYTES) return readFileSync(path, 'utf8');
  const head = readFileSync(path).subarray(0, MAX_RULES_BYTES).toString('utf8').replace(BROKEN_TAIL, '');
  return `${head}\n\n${m().rulesTruncated(kbOf(size), kbOf(MAX_RULES_BYTES))}`;
}

export const agentRulesFile = (cwd: string): string => (isFile(cwd, join(cwd, AGENT_RULES)) ? AGENT_RULES : CLAUDE_FOLDER_AGENT_RULES);

export interface CutRules { file: string; kb: number; read_kb: number }
export function cutRules(cwd: string): CutRules[] {
  return [agentRulesFile(cwd), CLAUDE_RULES].flatMap((file) => {
    const path = join(cwd, file);
    const found = fileInside(cwd, path);
    const size = found ? statSync(found).size : 0;
    return size > MAX_RULES_BYTES ? [{ file, kb: kbOf(size), read_kb: kbOf(MAX_RULES_BYTES) }] : [];
  });
}

export const REPO_SETTINGS_ON = 'on';
export const trustsRepoSettings = (project: { repo_settings: string }): boolean => project.repo_settings === REPO_SETTINGS_ON;
const RUNTIME_SETTINGS = ['.claude', '.mcp.json'];
const STATUS_PATH_AT = 3;
export interface KeptFrom { folder: string; paths: string[] }
const bytesOf = (path: string): Buffer | null => (existsSync(path) && statSync(path).isFile() ? readFileSync(path) : null);
const sameFile = (one: string, other: string): boolean => { const mine = bytesOf(one); const theirs = bytesOf(other); return mine !== null && theirs !== null && mine.equals(theirs); };
const keptUnder = (kept: KeptFrom, path: string) => kept.paths.some((one) => path === one || path.startsWith(`${one}/`));
export async function repoSettingsChanged(cwd: string, base: string, kept: KeptFrom = { folder: cwd, paths: [] }): Promise<boolean> {
  try {
    const committed = await git(cwd, 'diff', '--name-only', `${base}...HEAD`, '--', ...RUNTIME_SETTINGS);
    const open = (await git(cwd, 'status', '--porcelain', '--untracked-files=all', '--ignored', '--', ...RUNTIME_SETTINGS)).split('\n').filter(Boolean).map((line) => line.slice(STATUS_PATH_AT));
    const carried = (path: string) => keptUnder(kept, path) && sameFile(join(cwd, path), join(kept.folder, path));
    return Boolean(committed.trim()) || open.some((path) => !carried(path));
  } catch { return true; }
}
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

function rulesIn(root: string, folder: string, reads: ReadsItself): RulesFile[] {
  const agentsName = folder === root ? agentRulesFile(folder) : AGENT_RULES;
  const agents = readable(root, join(folder, agentsName))?.trim() ?? '';
  const claudeText = readable(root, join(folder, CLAUDE_RULES)) ?? '';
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

export function rulesChain(cwd: string, reads: ReadsItself): string {
  const root = repositoryRoot(cwd);
  return foldersDown(root, real(cwd)).flatMap((folder) => rulesIn(root, folder, reads)).map(rulesText).join('\n\n');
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

export function nearRules(cwd: string, reads: ReadsItself): NearRules {
  const start = real(cwd);
  const root = repositoryRoot(cwd);
  return (paths) => {
    const found = new Map<string, RulesFile>();
    for (const asked of paths) {
      const path = real(isAbsolute(asked) ? asked : resolve(start, asked));
      const folder = isFolder(path) ? path : dirname(path);
      for (const step of foldersDown(root, folder)) {
        if (inside(start, step)) continue;
        for (const file of rulesIn(root, step, reads)) found.set(file.path, file);
      }
    }
    return [...found.values()];
  };
}

export interface RulesGiven { touched(input: Record<string, unknown>): string; forget(): void }
export function nearRulesOnce(cwd: string, reads: ReadsItself): RulesGiven {
  const near = nearRules(cwd, reads);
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

import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { m } from '../../platform/i18n.js';

export const MAX_RULES_BYTES = 40_000;
const BYTES_PER_KB = 1000;
const BROKEN_TAIL = /�+$/;
export const CLAUDE_RULES = 'CLAUDE.md';
export const AGENT_RULES = 'AGENTS.md';
export const CLAUDE_FOLDER_AGENT_RULES = join('.claude', AGENT_RULES);

export const kbOf = (bytes: number): number => Math.round(bytes / BYTES_PER_KB);
const isFile = (path: string) => existsSync(path) && statSync(path).isFile();

export function readable(path: string): string | null {
  if (!isFile(path)) return null;
  const size = statSync(path).size;
  if (size <= MAX_RULES_BYTES) return readFileSync(path, 'utf8');
  const head = readFileSync(path).subarray(0, MAX_RULES_BYTES).toString('utf8').replace(BROKEN_TAIL, '');
  return `${head}\n\n${m().rulesTruncated(kbOf(size), kbOf(MAX_RULES_BYTES))}`;
}

export const agentRulesFile = (cwd: string): string => (isFile(join(cwd, AGENT_RULES)) ? AGENT_RULES : CLAUDE_FOLDER_AGENT_RULES);
const fileOf = (cwd: string, name: string) => (name === AGENT_RULES ? agentRulesFile(cwd) : name);

export interface CutRules { file: string; kb: number; read_kb: number }
export function cutRules(cwd: string): CutRules[] {
  return [agentRulesFile(cwd), CLAUDE_RULES].flatMap((file) => {
    const path = join(cwd, file);
    const size = isFile(path) ? statSync(path).size : 0;
    return size > MAX_RULES_BYTES ? [{ file, kb: kbOf(size), read_kb: kbOf(MAX_RULES_BYTES) }] : [];
  });
}

export const REPO_SETTINGS_ON = 'on';
export const trustsRepoSettings = (project: { repo_settings: string }): boolean => project.repo_settings === REPO_SETTINGS_ON;
const importLine = (file: string) => new RegExp(`^[ \\t]*@${file.replace('.', '\\.')}[ \\t]*$`, 'gm');

export function instructionsOf(cwd: string): string {
  const agentsFile = agentRulesFile(cwd);
  const agents = readable(join(cwd, agentsFile))?.trim() ?? '';
  const claude = (readable(join(cwd, CLAUDE_RULES)) ?? '').replace(importLine(AGENT_RULES), '').trim();
  return [agents ? m().projectRulesFrom(agentsFile, agents) : '', claude ? m().projectRulesFrom(CLAUDE_RULES, claude) : ''].filter(Boolean).join('\n\n');
}
export const claudeRulesOf = (cwd: string, repoSettings: boolean): string => (repoSettings ? missedRules(cwd, CLAUDE_RULES, AGENT_RULES) : instructionsOf(cwd));
export const claudeSettingSources = (repoSettings: boolean): 'project'[] => (repoSettings ? ['project'] : []);

export function missedRules(cwd: string, own: string, other: string): string {
  const otherFile = fileOf(cwd, other);
  const theirs = readable(join(cwd, otherFile));
  if (!theirs?.trim()) return '';
  const mine = readable(join(cwd, fileOf(cwd, own)));
  if (mine?.includes(`@${other}`) || mine?.includes(`@${otherFile}`)) return '';
  return m().projectRulesFrom(otherFile, theirs.trim());
}

export function unreadAgentRules(cwd: string): string {
  const file = agentRulesFile(cwd);
  const text = file === AGENT_RULES ? '' : readable(join(cwd, file))?.trim();
  return text ? m().projectRulesFrom(file, text) : '';
}

import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { m } from '../../platform/i18n.js';

const MAX_RULES_BYTES = 40_000;
export const CLAUDE_RULES = 'CLAUDE.md';
export const AGENT_RULES = 'AGENTS.md';

export const readable = (path: string): string | null => (existsSync(path) && statSync(path).isFile() && statSync(path).size <= MAX_RULES_BYTES ? readFileSync(path, 'utf8') : null);

export function missedRules(cwd: string, own: string, other: string): string {
  const theirs = readable(join(cwd, other));
  if (!theirs?.trim()) return '';
  const mine = readable(join(cwd, own));
  if (mine?.includes(`@${other}`)) return '';
  return m().projectRulesFrom(other, theirs.trim());
}

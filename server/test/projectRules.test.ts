import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AGENT_RULES, CLAUDE_RULES, missedRules } from '../src/agents/adapters/projectRules.js';

const made: string[] = [];
afterAll(() => { for (const folder of made) rmSync(folder, { recursive: true, force: true }); });
const folderWith = (files: Record<string, string>) => {
  const folder = mkdtempSync(join(tmpdir(), 'duckdock-rules-'));
  made.push(folder);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  return folder;
};

test('an agent gets the rules of the instruction file its own runtime does not read', () => {
  const both = folderWith({ [AGENT_RULES]: 'Use tabs.', [CLAUDE_RULES]: 'Be brief.' });
  expect(missedRules(both, CLAUDE_RULES, AGENT_RULES)).toContain('Use tabs.');
  expect(missedRules(both, AGENT_RULES, CLAUDE_RULES)).toContain('Be brief.');
  expect(missedRules(folderWith({ [CLAUDE_RULES]: 'See @AGENTS.md', [AGENT_RULES]: 'Use tabs.' }), CLAUDE_RULES, AGENT_RULES)).toBe('');
  expect(missedRules(folderWith({}), CLAUDE_RULES, AGENT_RULES)).toBe('');
});

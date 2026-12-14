import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { createProject } from '../src/db.js';
import { AGENT_RULES, CLAUDE_RULES, cutRules, MAX_RULES_BYTES, READS_ITSELF, rulesChain } from '../src/agents/adapters/projectRules.js';
import { run } from '../src/platform/command.js';
import { projectRepository } from '../src/projects/projectCommands.js';

const made: string[] = [];
afterAll(() => { for (const folder of made) rmSync(folder, { recursive: true, force: true }); });
const folderWith = (files: Record<string, string>) => {
  const folder = mkdtempSync(join(tmpdir(), 'duckdock-large-rules-'));
  made.push(folder);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(folder, name, '..'), { recursive: true });
    writeFileSync(join(folder, name), text);
  }
  return folder;
};
const LARGE_KB = 63;
const BYTES_PER_KB = 1000;
const line = 'Always run the full check before you hand in the work.\n';
const large = `FIRST RULE\n${line.repeat(Math.ceil((LARGE_KB * BYTES_PER_KB) / line.length))}`.slice(0, LARGE_KB * BYTES_PER_KB - 'LAST RULE'.length) + 'LAST RULE';

test('a large AGENTS.md reaches the agent up to the limit, with a line that says it was cut', () => {
  const repo = folderWith({ [AGENT_RULES]: large });
  const given = rulesChain(repo, READS_ITSELF.claude);
  expect(given).toContain('FIRST RULE');
  expect(given).not.toContain('LAST RULE');
  expect(given).toContain(`truncated at ${MAX_RULES_BYTES / BYTES_PER_KB} KB`);
  expect(rulesChain(repo, READS_ITSELF.nothing)).toContain('FIRST RULE');
});

test('the project and the run say how much of a large AGENTS.md agents read', async () => {
  const repo = folderWith({ [AGENT_RULES]: large, [CLAUDE_RULES]: 'Be brief.' });
  expect(cutRules(repo)).toEqual([{ file: AGENT_RULES, kb: LARGE_KB, read_kb: MAX_RULES_BYTES / BYTES_PER_KB }]);
  const project = createProject({ name: 'Large rules', repo_path: repo, base_branch: 'main', slots: 1 });
  const facts = await run(projectRepository, { id: project.id }, { kind: 'operator' });
  expect(facts.rules_cut).toEqual([{ file: AGENT_RULES, kb: LARGE_KB, read_kb: MAX_RULES_BYTES / BYTES_PER_KB }]);
});

test('.claude/AGENTS.md is read when the repository has no AGENTS.md at its root', () => {
  const tucked = folderWith({ [join('.claude', AGENT_RULES)]: 'Use tabs.' });
  expect(rulesChain(tucked, READS_ITSELF.claude)).toContain('Use tabs.');
  expect(rulesChain(tucked, READS_ITSELF.nothing)).toContain('Use tabs.');
  expect(rulesChain(tucked, READS_ITSELF.agents)).toContain('Use tabs.');
  const both = folderWith({ [AGENT_RULES]: 'Root rules.', [join('.claude', AGENT_RULES)]: 'Tucked rules.' });
  expect(rulesChain(both, READS_ITSELF.nothing)).toContain('Root rules.');
  expect(rulesChain(both, READS_ITSELF.nothing)).not.toContain('Tucked rules.');
  expect(rulesChain(both, READS_ITSELF.agents)).toBe('');
});

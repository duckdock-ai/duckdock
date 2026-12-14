import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AGENT_RULES, CLAUDE_RULES, READS_ITSELF, nearRules, nearRulesOnce, rulesChain, touchedPaths } from '../src/agents/adapters/projectRules.js';

const made: string[] = [];
afterAll(() => { for (const folder of made) rmSync(folder, { recursive: true, force: true }); });
const repoWith = (files: Record<string, string>) => {
  const folder = mkdtempSync(join(tmpdir(), 'duckdock-rules-'));
  made.push(folder);
  mkdirSync(join(folder, '.git'));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(folder, name, '..'), { recursive: true });
    writeFileSync(join(folder, name), text);
  }
  return folder;
};

test('an agent gets the rules of the instruction file its own runtime does not read', () => {
  const both = repoWith({ [AGENT_RULES]: 'Use tabs.', [CLAUDE_RULES]: 'Be brief.' });
  expect(rulesChain(both, READS_ITSELF.claude)).toContain('Use tabs.');
  expect(rulesChain(both, READS_ITSELF.claude)).not.toContain('Be brief.');
  expect(rulesChain(both, READS_ITSELF.agents)).toContain('Be brief.');
  expect(rulesChain(both, READS_ITSELF.agents)).not.toContain('Use tabs.');
  expect(rulesChain(repoWith({ [CLAUDE_RULES]: 'See\n@AGENTS.md', [AGENT_RULES]: 'Use tabs.' }), READS_ITSELF.claude)).toBe('');
  expect(rulesChain(repoWith({}), READS_ITSELF.nothing)).toBe('');
});

test('the chain runs from the repository root to the folder an agent starts in, the nearest file last', () => {
  const repo = repoWith({ [AGENT_RULES]: 'Root rules.', [join('web', AGENT_RULES)]: 'Web rules.', [join('web', 'app', CLAUDE_RULES)]: 'App rules.', [join('server', AGENT_RULES)]: 'Server rules.' });
  const chain = rulesChain(join(repo, 'web', 'app'), READS_ITSELF.nothing);
  expect(chain.indexOf('Root rules.')).toBeLessThan(chain.indexOf('Web rules.'));
  expect(chain.indexOf('Web rules.')).toBeLessThan(chain.indexOf('App rules.'));
  expect(chain).toContain('web/AGENTS.md');
  expect(chain).not.toContain('Server rules.');
  expect(rulesChain(join(repo, 'web'), READS_ITSELF.agents)).toBe('');
  expect(rulesChain(join(repo, 'web', 'app'), READS_ITSELF.agents)).toContain('App rules.');
});

test('rules of a deeper folder come when the agent first touches a file there', () => {
  const repo = repoWith({ [AGENT_RULES]: 'Root rules.', [join('web', AGENT_RULES)]: 'Web rules.', [join('web', 'src', 'App.tsx')]: '' });
  const near = nearRules(repo, READS_ITSELF.nothing);
  expect(near(['README.md'])).toEqual([]);
  expect(near(['web/src/App.tsx']).map((file) => file.text)).toEqual(['Web rules.']);
  expect(near([join(repo, 'web')]).map((file) => file.shown)).toEqual([join('web', AGENT_RULES)]);
  expect(near(['/elsewhere/AGENTS.md'])).toEqual([]);
  expect(nearRules(repo, READS_ITSELF.agents)(['web/src/App.tsx'])).toEqual([]);
  const once = nearRulesOnce(repo, READS_ITSELF.nothing);
  expect(once.touched({ file_path: 'web/src/App.tsx' })).toContain('Web rules.');
  expect(once.touched({ path: 'web' })).toBe('');
  once.forget();
  expect(once.touched({ path: 'web' })).toContain('Web rules.');
});

test('the paths an agent touches are read from file tools and from a patch', () => {
  expect(touchedPaths({ file_path: 'a.ts', pattern: 'x' })).toEqual(['a.ts']);
  expect(touchedPaths({ input: '*** Begin Patch\n*** Update File: web/a.ts\n@@\n*** Add File: b.ts\n*** End Patch' })).toEqual(['web/a.ts', 'b.ts']);
});

test('a path that runs through a file is touched without an error', () => {
  const repo = repoWith({ [AGENT_RULES]: 'Root rules.', scratch: 'a file, not a folder' });
  expect(nearRules(repo, READS_ITSELF.nothing)(['scratch/sum.ts'])).toEqual([]);
});

test('a shell command touches the paths among its words', () => {
  expect(touchedPaths({ command: 'tail -n 30 web/src/styles/chat.css && grep -n hint docs/engineering.md | head -5' })).toEqual(['web/src/styles/chat.css', 'docs/engineering.md']);
  expect(touchedPaths({ command: "printf '%s' '.x {}' >> web/src/a.css" })).toContain('web/src/a.css');
  const repo = repoWith({ [join('web', AGENT_RULES)]: 'Web rules.', [join('web', 'a.css')]: '' });
  expect(nearRules(repo, READS_ITSELF.nothing)(touchedPaths({ command: 'cat web/a.css' })).map((file) => file.text)).toEqual(['Web rules.']);
});

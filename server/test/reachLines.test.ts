import { expect, test } from 'bun:test';
import { reachLines, type Reach, type ReachWords } from '../../web/src/settings/reachLines.js';

const every = ['claude-code', 'duckdock', 'codex'];
const words: ReachWords = {
  runtimes: { 'claude-code': 'Claude Code', duckdock: 'own', codex: 'Codex' },
  reachParts: { skills: 'Skills', commands: 'Commands', agents: 'Agents', hooks: 'Hooks', mcp: 'MCP servers' },
  reachPartsInList: { skills: 'skills', commands: 'commands', agents: 'agents', hooks: 'hooks', mcp: 'MCP servers' },
  allWorkEverywhere: (parts) => `all: ${parts}`,
  worksEverywhere: (part) => `every: ${part}`,
  worksOn: (part, runtimes) => `${part} on ${runtimes}`,
  hookOnlyOn: (event, runtimes) => `${event} only on ${runtimes}`,
};

test('when every part works on every engine the card says it once', () => {
  const reach: Reach[] = [{ part: 'skills', runtimes: every }, { part: 'agents', runtimes: every }, { part: 'hooks', runtimes: every }];
  expect(reachLines(words, reach)).toEqual(['all: Skills, agents and hooks']);
});

test('when the engines differ the card has a line per part', () => {
  const reach: Reach[] = [{ part: 'skills', runtimes: every }, { part: 'mcp', runtimes: ['claude-code', 'codex'] }, { part: 'hooks', runtimes: ['claude-code'], event: 'Notification' }];
  expect(reachLines(words, reach)).toEqual(['every: Skills', 'MCP servers on Claude Code and Codex', 'Notification only on Claude Code']);
  expect(reachLines(words, [])).toEqual([]);
});

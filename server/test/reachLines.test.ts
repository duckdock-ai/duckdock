import { expect, test } from 'bun:test';
import { reachLines, type Reach, type ReachWords } from '../../web/src/settings/reachLines.js';

const every = ['claude-code', 'duckdock', 'codex'];
const words: ReachWords = {
  listed: (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1) ?? ''}`),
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
  expect(reachLines(words, reach, every)).toEqual(['all: Skills, agents and hooks']);
});

test('when the engines differ the card has a line per part', () => {
  const reach: Reach[] = [{ part: 'skills', runtimes: every }, { part: 'mcp', runtimes: ['claude-code', 'codex'] }, { part: 'hooks', runtimes: ['claude-code'], event: 'Notification' }];
  expect(reachLines(words, reach, every)).toEqual(['every: Skills', 'MCP servers on Claude Code and Codex', 'Notification only on Claude Code']);
  expect(reachLines(words, [], every)).toEqual([]);
});

test('a part reaches every engine only when each engine is named, whatever the count', () => {
  const reach: Reach[] = [{ part: 'skills', runtimes: ['claude-code', 'codex', 'claude-code'] }];
  expect(reachLines(words, reach, every)).toEqual(['Skills on Claude Code, Codex and Claude Code']);
  expect(reachLines(words, [{ part: 'skills', runtimes: [...every, 'next'] }], every)).toEqual(['all: Skills']);
});

test('the dictionary joins the names, so another language words the list its own way', () => {
  const joined: ReachWords = { ...words, listed: (items) => items.join(' + ') };
  const reach: Reach[] = [{ part: 'mcp', runtimes: ['claude-code', 'codex'] }];
  expect(reachLines(joined, reach, every)).toEqual(['MCP servers on Claude Code + Codex']);
});

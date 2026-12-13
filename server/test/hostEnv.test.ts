import { expect, test } from 'bun:test';
import { hostEnv } from '../src/agents/adapters/hostEnv.js';
import { effortOf } from '../src/platform/effort.shared.js';

test('an effort level set in the shell does not reach agents, so the one chosen in DuckDock holds', () => {
  process.env.CLAUDE_CODE_EFFORT_LEVEL = 'max';
  expect(hostEnv().CLAUDE_CODE_EFFORT_LEVEL).toBeUndefined();
  expect(hostEnv().PATH).toBe(process.env.PATH);
  delete process.env.CLAUDE_CODE_EFFORT_LEVEL;
});

test('only a known effort level is passed on; empty leaves it to the model', () => {
  expect(effortOf('high')).toBe('high');
  expect(effortOf('')).toBeUndefined();
  expect(effortOf('turbo')).toBeUndefined();
});

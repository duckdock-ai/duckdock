import { expect, test } from 'bun:test';
import { fitsRun, mcpNameOf, TOOL_NAME } from '../src/plugins/tools.js';

test('a plugin tool is offered only to the roles it names, and a read-only step gets only reading tools', () => {
  const work = { role: 'work' as const, readOnly: false };
  const review = { role: 'review' as const, readOnly: true };
  expect(fitsRun({}, 'write', work)).toBe(true);
  expect(fitsRun({}, 'write', review)).toBe(false);
  expect(fitsRun({}, 'read', review)).toBe(true);
  expect(fitsRun({ roles: ['work'] }, 'read', review)).toBe(false);
  expect(fitsRun({ roles: ['review'] }, 'read', review)).toBe(true);
});

test('a plugin tool is named for the agent from its plugin and its own name', () => {
  expect(mcpNameOf('time-keeper', 'log_hours')).toBe('time_keeper_log_hours');
  expect(TOOL_NAME.test('log_hours')).toBe(true);
  expect(TOOL_NAME.test('Log-hours')).toBe(false);
});

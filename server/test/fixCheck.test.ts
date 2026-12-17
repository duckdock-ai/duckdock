import { expect, test } from 'bun:test';
import { FIX_OUTPUT_CHARS, failureOutput, fixable } from '../src/shapes/fixCheck.shared.js';

const step = (more: Partial<Parameters<typeof fixable>[0]>) => ({ performer: 'dock', status: 'done', outcome: 'fail', note: 'bun test failed', output: '', ...more });

test('Fix is offered on a check DuckDock ran that failed, and carries the end of its output', () => {
  expect(fixable(step({}))).toBe(true);
  expect(fixable(step({ outcome: 'pass' }))).toBe(false);
  expect(fixable(step({ performer: 'agent' }))).toBe(false);
  expect(fixable(step({ outcome: null, status: 'failed' }))).toBe(true);
  expect(failureOutput(step({ output: JSON.stringify('1 failed\nexpected 2') }))).toBe('1 failed\nexpected 2');
  expect(failureOutput(step({ output: JSON.stringify({ command: 'bun test', passed: false, output: 'FAIL cart.test.ts' }) }))).toBe('FAIL cart.test.ts');
  const long = 'x'.repeat(FIX_OUTPUT_CHARS) + 'END';
  expect(failureOutput(step({ output: long })).endsWith('END')).toBe(true);
  expect(failureOutput(step({ output: long })).length).toBe(FIX_OUTPUT_CHARS);
});

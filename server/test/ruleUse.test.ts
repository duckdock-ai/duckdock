import { expect, test } from 'bun:test';
import { z } from 'zod';
import { CommandError, define, forget, run, type Actor } from '../src/platform/command.js';

const ruleActor = (decides: boolean): Actor => ({ kind: 'rule', name: 'A rule', ruleId: 'r1', projectId: 'p1', by: 'Ann', decides, event: {} });
const commandOf = (name: string, rules?: 'free' | 'decides') => define({ name, effect: 'write', description: name, input: z.object({}), run: () => 'ran', ...(rules ? { rules } : {}) });

test('a rule runs only a command that allows rules, and a decision only when the rule may decide', () => {
  const silent = commandOf('test.silent');
  const free = commandOf('test.free', 'free');
  const decision = commandOf('test.decision', 'decides');
  expect(() => run(silent, {}, ruleActor(true))).toThrow(CommandError);
  expect(run(free, {}, ruleActor(false))).toBe('ran');
  expect(() => run(decision, {}, ruleActor(false))).toThrow(CommandError);
  expect(run(decision, {}, ruleActor(true))).toBe('ran');
  expect(run(silent, {}, { kind: 'operator' })).toBe('ran');
  for (const name of ['test.silent', 'test.free', 'test.decision']) forget(name);
});

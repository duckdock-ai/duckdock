import { expect, test } from 'bun:test';
import { proseFindings, proseRulesText } from '../src/platform/prose.js';

test('mechanical writing checks name the rule and the words that break it', () => {
  expect(proseFindings('This seamless change is not just a fix, but a redesign. It is significantly faster.').map((one) => [one.rule, one.excerpt])).toEqual([
    ['P3', 'seamless'], ['P4', 'not just a fix, but'], ['P2', 'significantly faster'],
  ]);
  expect(proseFindings('Это не просто правка, а новая схема; бесшовный переход.').map((one) => one.rule).sort()).toEqual(['P3', 'P4']);
  expect(proseFindings('Moved the check from 2 s to 300 ms; the restart is not checked.')).toEqual([]);
  expect(proseRulesText()).toMatch(/P1\. .+\nP2\. /);
});

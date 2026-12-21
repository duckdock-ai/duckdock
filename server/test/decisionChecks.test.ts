import { expect, test } from 'bun:test';
import { troubleFirst } from '../../web/src/tasks/evidenceOrder.js';
import { branchShown } from '../../web/src/tasks/decision.js';

test('a check that did not pass comes before the ones that passed', () => {
  const shown = troubleFirst([{ kind: 'goals', state: 'passed' }, { kind: 'links', state: 'failed' }, { kind: 'check', state: 'outdated' }]);
  expect(shown.map((one) => one.kind)).toEqual(['links', 'check', 'goals']);
});

test('the branch shows by its own name, without the task id path', () => {
  expect(branchShown('duckdock/c79d7163/add-grandtotal', 'c79d7163')).toBe('add-grandtotal');
  expect(branchShown('feature/login', 'c79d7163')).toBe('feature/login');
});

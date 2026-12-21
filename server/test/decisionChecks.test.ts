import { expect, test } from 'bun:test';
import { troubleFirst } from '../../web/src/tasks/EvidenceLine.js';

test('a check that did not pass comes before the ones that passed', () => {
  const shown = troubleFirst([{ kind: 'goals', state: 'passed' as const }, { kind: 'links', state: 'failed' as const }, { kind: 'check', state: 'outdated' as const }]);
  expect(shown.map((one) => one.kind)).toEqual(['links', 'check', 'goals']);
});

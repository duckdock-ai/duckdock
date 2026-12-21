import { expect, test } from 'bun:test';
import { withBriefKeys } from '../../web/src/tasks/briefKeys.js';
import { forSomeoneElse } from '../../web/src/platform/forPerson.js';

test('the brief of a new task plays line by line', () => {
  const input = { title: 'Add a FAQ', brief: { objective: 'Answer two questions', deliver: 'FAQ.md', scope: '', check: 'Read it' } };
  expect(withBriefKeys(input, ['objective', 'deliver', 'scope', 'check'])).toEqual({ title: 'Add a FAQ', 'brief.objective': 'Answer two questions', 'brief.deliver': 'FAQ.md', 'brief.check': 'Read it' });
});

test('on a machine with one person, what the lead did is shown to them', () => {
  expect(forSomeoneElse('person-1', null)).toBe(false);
  expect(forSomeoneElse('person-1', 'person-1')).toBe(false);
  expect(forSomeoneElse('person-2', 'person-1')).toBe(true);
  expect(forSomeoneElse(null, 'person-1')).toBe(false);
});

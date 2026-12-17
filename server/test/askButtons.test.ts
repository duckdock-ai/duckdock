import { expect, test } from 'bun:test';
import { askButtons, choiceForKey, keyedChoices } from '../../web/src/platform/askButtons.js';

test('a permission card shows allow once, one remembering scope with the rest folded, and deny, each on its own digit', () => {
  const lead = askButtons(['once', 'session', 'project', 'always', 'refuse']);
  expect(lead).toEqual({ allow: 'once', here: 'project', scopes: ['session', 'project', 'always'], deny: 'refuse', stop: null });
  expect(keyedChoices(lead)).toEqual(['once', 'project', 'refuse']);
  expect(['1', '2', '3', 'Enter', 'Escape', '4'].map((key) => choiceForKey(lead, 'command', key))).toEqual(['once', 'project', 'refuse', 'once', 'refuse', null]);
  expect(askButtons(['once', 'task', 'refuse']).here).toBe('task');
});

test('Enter never grants an address, and a pause card keys continue, return and stop', () => {
  const host = askButtons(['task', 'project', 'always', 'refuse']);
  expect(choiceForKey(host, 'host', 'Enter')).toBeNull();
  expect(choiceForKey(host, 'host', '1')).toBe('task');
  const pause = askButtons(['once', 'refuse', 'stop']);
  expect(keyedChoices(pause)).toEqual(['once', 'refuse', 'stop']);
  expect(choiceForKey(pause, 'pause', 'Escape')).toBe('refuse');
});

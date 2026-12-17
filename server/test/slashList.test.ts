import { expect, test } from 'bun:test';
import { SLASH_GROUPS, SLASH_LIST, slashFound, slashTyped } from '../src/chat/slashList.shared.js';
import { messagesIn } from '../src/platform/i18n.js';

test('the slash list is one list: unique names in four groups, worded in ru and en, the often used first and then by group', () => {
  const names = SLASH_LIST.map((one) => one.name);
  expect(new Set(names).size).toBe(names.length);
  expect(SLASH_GROUPS.every((group) => SLASH_LIST.some((one) => one.group === group))).toBe(true);
  for (const language of ['ru', 'en'] as const) expect(names.filter((name) => !messagesIn(language).slash.about[name])).toEqual([]);
  const shown = slashFound(SLASH_LIST, '');
  const often = SLASH_LIST.filter((one) => one.often).length;
  expect(shown.slice(0, often).every((one) => one.often)).toBe(true);
  expect(shown.slice(often).map((one) => one.group)).toEqual([...shown.slice(often).map((one) => one.group)].sort((a, b) => SLASH_GROUPS.indexOf(a) - SLASH_GROUPS.indexOf(b)));
  expect(slashFound(SLASH_LIST, 'ta').map((one) => one.name)).toEqual(['task', 'tasks', 'state', 'status']);
  expect(slashTyped('/goal finish by 18:00')).toEqual({ name: 'goal', args: 'finish by 18:00' });
});

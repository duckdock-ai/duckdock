import { expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import '../src/chat/chat.js';
import { commandNames, firstSentence } from '../src/chat/leadTools.js';
import { commands } from '../src/platform/command.js';

const FULL_SHARE = 5;

test('the list of commands the lead agent reads first gives the names by area, a fraction of the full descriptions', () => {
  const open = commands().filter((one) => one.lead !== 'never');
  const listed = JSON.stringify(commandNames(open));
  const full = JSON.stringify(open.map((one) => ({ name: one.name, effect: one.effect, does: one.description })));
  expect(listed.length).toBeLessThan(full.length / FULL_SHARE);
  expect(Object.values(commandNames(open)).flat().sort()).toEqual(open.map((one) => one.name).sort());
  expect(commandNames(open).task).toContain('task.create');
  expect(firstSentence('Run a task again. It keeps its branch.')).toBe('Run a task again.');
  expect(firstSentence('No end here')).toBe('No end here');
});

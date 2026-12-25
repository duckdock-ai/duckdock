import { expect, test } from 'bun:test';
import { savedCommandOf, type NamedCommand } from '../../web/src/projects/commandList.js';

const dev: NamedCommand = { name: 'dev', command: 'npm run dev' };
const tests: NamedCommand = { name: 'tests', command: 'npm test' };

test('a command row keeps its saved command, and so its Start and Stop, while the person edits it', () => {
  const stored = [dev, tests];
  expect(savedCommandOf([{ ...dev, command: 'npm run dev -- --port $PORT' }, tests], stored, 0)).toEqual(dev);
  expect(savedCommandOf([{ ...dev, name: 'dev server' }, tests], stored, 0)).toEqual(dev);
  expect(savedCommandOf([tests], stored, 0)).toEqual(tests);
  expect(savedCommandOf([dev, tests, { name: '', command: '' }], stored, 2)).toBeUndefined();
  expect(savedCommandOf([{ name: 'tests', command: 'npm test -- --watch' }, dev], stored, 0)).toEqual(tests);
});

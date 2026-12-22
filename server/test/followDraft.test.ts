import { expect, test } from 'bun:test';
import { followDirty, followEdit, followStart, followStored, followTake } from '../../web/src/platform/followDraft.js';
import { filledCommands, sameCommands, type NamedCommand } from '../../web/src/projects/commandList.js';

const dev: NamedCommand = { name: 'Dev server', command: 'npm run dev' };
const install: NamedCommand = { name: 'Install', command: 'npm ci' };
const tests: NamedCommand = { name: 'Tests', command: 'npm test -- --watch' };

test('a form nobody touched follows a command the lead added', () => {
  const opened = followStart([dev]);
  const after = followStored(opened, [dev, install], sameCommands);
  expect(after.draft).toEqual([dev, install]);
  expect(after.incoming).toBeNull();
  expect(followDirty(after, sameCommands)).toBe(false);
});

test('a remote change while the person edits keeps both sides and saves nothing over the other', () => {
  const editing = followEdit(followStart([dev]), [dev, tests], sameCommands);
  const after = followStored(editing, [dev, install], sameCommands);
  expect(after.draft).toEqual([dev, tests]);
  expect(after.incoming).toEqual([dev, install]);
  expect(followDirty(after, sameCommands)).toBe(true);
  expect(followTake(after).draft).toEqual([dev, install]);
  expect(followTake(after).incoming).toBeNull();
});

test('saving my version over the new one settles the form on what was saved', () => {
  const conflicted = followStored(followEdit(followStart([dev]), [dev, tests], sameCommands), [dev, install], sameCommands);
  const saved = followStored(conflicted, filledCommands(conflicted.draft), sameCommands);
  expect(saved.incoming).toBeNull();
  expect(followDirty(saved, sameCommands)).toBe(false);
});

test('an edit that matches the new version, or a change back to the start, clears the notice', () => {
  const conflicted = followStored(followEdit(followStart([dev]), [dev, tests], sameCommands), [dev, install], sameCommands);
  expect(followEdit(conflicted, [dev, install], sameCommands).incoming).toBeNull();
  expect(followStored(conflicted, [dev], sameCommands).incoming).toBeNull();
});

test('an empty row the person added does not count as an edit', () => {
  const blank = followEdit(followStart([dev]), [dev, { name: '', command: '' }], sameCommands);
  expect(followStored(blank, [dev, install], sameCommands).draft).toEqual([dev, install]);
});

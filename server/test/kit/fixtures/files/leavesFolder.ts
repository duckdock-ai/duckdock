import { expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scratch } from '../../temp.js';

test('writes a folder and leaves it to the preload', () => {
  const folder = scratch('left');
  writeFileSync(join(folder, 'note.txt'), 'left behind');
  console.log(`root=${join(process.env.DUCKDOCK_HOME ?? '', '..')}`);
  expect(folder.startsWith(join(process.env.DUCKDOCK_HOME ?? '', '..'))).toBe(true);
});

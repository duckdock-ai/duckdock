import { expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pluginEnable, pluginsDir } from '../src/plugins/folder.js';
import { reloaded } from '../src/plugins/manage.js';
import { commandNamed, run } from '../src/platform/command.js';

const speaker = (word: string) => `export default { id: 'swapped', register(api) { api.command({ name: 'swapped.say', effect: 'read', description: 'Say the word.', input: api.z.object({}), run: () => ({ word: '${word}' }) }); } };\n`;
const operator = { kind: 'operator' } as const;

test('a plugin that reloads keeps its commands until the new code has replaced them', async () => {
  const folder = join(pluginsDir(), 'swapped');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'plugin.json'), JSON.stringify({ id: 'swapped', name: 'Swapped', api: 1, entry: 'index.js' }));
  writeFileSync(join(folder, 'index.js'), speaker('first'));
  await run(pluginEnable, { id: 'swapped' }, operator);
  writeFileSync(join(folder, 'index.js'), speaker('second'));
  const reloading = reloaded('swapped');
  expect(commandNamed('swapped.say')).toBeDefined();
  await reloading;
  const said = commandNamed('swapped.say');
  expect(await said?.run({}, operator)).toEqual({ word: 'second' });
});

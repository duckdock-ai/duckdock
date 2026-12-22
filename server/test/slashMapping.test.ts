import './kit/core.js';
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { SLASH_LIST } from '../src/chat/slashList.shared.js';
import { slashMenu } from '../src/chat/slashMenu.js';
import { commands } from '../src/platform/command.js';

const SOURCE = join(import.meta.dir, '..', 'src');
const LOADED_BY_THE_SERVER = /^import '\.\/(.+)';$/gm;
for (const [, module] of readFileSync(join(SOURCE, 'server.ts'), 'utf8').matchAll(LOADED_BY_THE_SERVER)) await import(join(SOURCE, module ?? ''));
for (const route of readdirSync(join(SOURCE, 'routes'))) await import(join(SOURCE, 'routes', route));
for (const area of ['chat/goals.js', 'evals/evalCommands.js', 'tasks/triggers.js']) await import(join(SOURCE, area));
const NOT_LANDED = ['task.catch_up', 'attention.snooze'];

test('every slash command maps to a registry command the lead agent reaches, and one that has not landed stays hidden', () => {
  const known = new Set(commands().map((one) => one.name));
  const missing = SLASH_LIST.flatMap((one) => (one.command && !known.has(one.command) && !NOT_LANDED.includes(one.command) ? [`${one.name} → ${one.command}`] : []));
  expect(missing).toEqual([]);
  const shown = new Set(slashMenu().map((one) => one.name));
  expect(SLASH_LIST.filter((one) => one.command && !known.has(one.command)).every((one) => !shown.has(one.name))).toBe(true);
  expect(shown.has('goal')).toBe(true);
});

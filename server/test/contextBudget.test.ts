import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { runTools } from '../src/flows/runtools.js';
import { commands } from '../src/platform/command.js';

const SOURCE = join(import.meta.dir, '..', 'src');
const LOADED_BY_THE_SERVER = /^import '\.\/(.+)';$/gm;
for (const [, module] of readFileSync(join(SOURCE, 'server.ts'), 'utf8').matchAll(LOADED_BY_THE_SERVER)) await import(join(SOURCE, module ?? ''));

const TASK_TOOLS_CHARS = 9_000;
const COMMAND_CHARS = 1_600;
const TOOL_CHARS = 1_000;

test('the tools every task agent of the running server gets stay within their share of the context', () => {
  const chars = runTools().reduce((sum, tool) => sum + tool.description.length + JSON.stringify(tool.inputSchema).length, 0);
  expect(chars).toBeLessThanOrEqual(TASK_TOOLS_CHARS);
  const long = runTools().filter((tool) => tool.description.length > TOOL_CHARS).map((tool) => tool.name);
  expect(long).toEqual([]);
});

test('no command says more than an agent can read at a glance', () => {
  const long = commands().filter((command) => command.description.length > COMMAND_CHARS).map((command) => `${command.name}: ${command.description.length}`);
  expect(long).toEqual([]);
});

import { afterAll, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { allowedProgram, program, UnknownProgram } from '../src/agents/adapters/duckdock/programs.js';
import { sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';
import { scopeOf } from '../src/agents/adapters/duckdock/scope.js';
import { shellTools, type ShellPlace } from '../src/agents/adapters/duckdock/shellTool.js';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'duckdock-programs-')));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const work = realpathSync(mkdtempSync(join(root, 'work-')));
const scratch = realpathSync(mkdtempSync(join(root, 'scratch-')));
const outside = realpathSync(mkdtempSync(join(root, 'outside-')));

const placeOf = (isolated: boolean): ShellPlace => ({
  scope: scopeOf(work, [], scratch),
  env: { PATH: process.env.PATH ?? '' },
  isolation: isolated ? { write: [work], read: [work], denyRead: [outside], denyWrite: [], local: { any: false, ports: [], never: [], sockets: [] } } : null,
  proxy: null,
});

async function bash(place: ShellPlace, command: string) {
  const shell = shellTools(place);
  const tool = shell.tools[0];
  if (!tool) throw new Error('Bash');
  try { return await tool.run(tool.input.parse({ command }), new AbortController().signal); } finally { shell.close(); }
}

test('a program outside the known list is refused even when it is named like the shell', () => {
  const spoofed = join(outside, 'bash');
  writeFileSync(spoofed, '#!/bin/sh\necho spoofed\n');
  chmodSync(spoofed, 0o755);
  expect(() => allowedProgram(spoofed)).toThrow(UnknownProgram);
  expect(() => allowedProgram('bash')).toThrow(UnknownProgram);
  expect(allowedProgram(program('bash'))).toBe(program('bash'));
  expect(allowedProgram(program('self'))).toBe(program('self'));
});

test('the shell refuses to start in a folder outside the run\'s place', async () => {
  const place = placeOf(false);
  const moved: ShellPlace = { ...place, scope: { ...place.scope, cwd: outside } };
  expect(bash(moved, 'pwd')).rejects.toThrow('outside the working copy');
});

test('normal commands still run with isolation off', async () => {
  expect(await bash(placeOf(false), 'echo hello; pwd')).toEqual({ text: `hello\n${work}` });
});

test.if(sandboxReady())('normal commands still run with isolation on', async () => {
  expect(await bash(placeOf(true), 'echo hello; pwd')).toEqual({ text: `hello\n${work}` });
});

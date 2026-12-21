import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { run } from '../src/platform/command.js';
import { sourceFolders, sourcePick } from '../src/projects/projectCommands.js';

const operator = { kind: 'operator' } as const;
const fakeBin = mkdtempSync(join(tmpdir(), 'duckdock-fake-chooser-'));
const opened = join(fakeBin, 'opened');
const browsed = mkdtempSync(join(tmpdir(), 'duckdock-browsed-'));
const savedPath = process.env.PATH;
const PICK_ANSWER = 'DUCKDOCK_PICK_ANSWER';
const NO_DIALOGS = 'DUCKDOCK_NO_DIALOGS';

beforeAll(() => {
  const chooser = join(fakeBin, 'osascript');
  writeFileSync(chooser, `#!/bin/sh\ntouch ${JSON.stringify(opened)}\necho "execution error: User canceled. (-128)" >&2\nexit 1\n`);
  chmodSync(chooser, 0o755);
  process.env.PATH = `${fakeBin}${delimiter}${savedPath ?? ''}`;
});
afterEach(() => { delete process.env[PICK_ANSWER]; delete process.env[NO_DIALOGS]; rmSync(opened, { force: true }); });
afterAll(() => { process.env.PATH = savedPath; rmSync(fakeBin, { recursive: true, force: true }); rmSync(browsed, { recursive: true, force: true }); });

test('under a test run the folder chooser of the machine is never opened: the pick is refused with the reason', async () => {
  await expect(Promise.resolve().then(() => run(sourcePick, {}, operator))).rejects.toThrow('folder chooser does not open');
  expect(existsSync(opened)).toBe(false);
});

test('under a test run the folder list does not offer the chooser of the machine', async () => {
  const folders = await run(sourceFolders, { path: browsed }, operator);
  expect(folders.native).toBe(false);
});

test('a run without dialogs takes the stubbed answer as the chosen folder and offers it, without opening anything', async () => {
  const chosen = mkdtempSync(join(tmpdir(), 'duckdock-chosen-'));
  process.env[PICK_ANSWER] = chosen;
  expect(await run(sourcePick, {}, operator)).toEqual({ path: chosen });
  expect((await run(sourceFolders, { path: browsed }, operator)).native).toBe(true);
  expect(existsSync(opened)).toBe(false);
  rmSync(chosen, { recursive: true, force: true });
});

test('an empty stubbed answer reads as a cancelled choice', async () => {
  process.env[PICK_ANSWER] = '';
  expect(await run(sourcePick, {}, operator)).toEqual({ path: null });
  expect(existsSync(opened)).toBe(false);
});

test('the flag for runs without dialogs refuses the chooser outside a test run too', async () => {
  const savedRun = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  process.env[NO_DIALOGS] = '1';
  try {
    await expect(Promise.resolve().then(() => run(sourcePick, {}, operator))).rejects.toThrow('folder chooser does not open');
    expect(existsSync(opened)).toBe(false);
  } finally { process.env.NODE_ENV = savedRun; }
});

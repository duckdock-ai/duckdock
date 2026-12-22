import { afterAll, beforeAll, expect, test } from 'bun:test';
import { chmodSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { sandboxEnv } from '../src/flows/agentLimits.js';
import { openSignedIn } from '../src/people/openBrowser.js';
import { canOpenOnDesktop, heldBackFromDesktop, openOnDesktop } from '../src/platform/opener.js';
import { scratch } from './kit/temp.js';

const fakeBin = scratch('fake-opener');
const savedPath = process.env.PATH;
const ORIGIN = 'http://127.0.0.1:4962';

beforeAll(() => {
  for (const name of ['open', 'xdg-open']) {
    writeFileSync(join(fakeBin, name), '#!/bin/sh\nexit 0\n');
    chmodSync(join(fakeBin, name), 0o755);
  }
  process.env.PATH = `${fakeBin}${delimiter}${savedPath ?? ''}`;
});
afterAll(() => { process.env.PATH = savedPath; rmSync(fakeBin, { recursive: true, force: true }); });

test('under a test run nothing opens on the desktop: the opener refuses and keeps what it would have opened', () => {
  const folder = scratch('not-opened');
  expect(canOpenOnDesktop()).toBe(false);
  expect(openOnDesktop(folder)).toBe(false);
  expect(heldBackFromDesktop()).toContain(folder);
  rmSync(folder, { recursive: true, force: true });
});

test('the sign-in button opens no browser tab under a test run, and the page it would have opened is kept', () => {
  expect(openSignedIn(ORIGIN, () => 'one-time-code')).toEqual({ opened: false });
  expect(heldBackFromDesktop().some((page) => page.endsWith('open.html'))).toBe(true);
});

test('a DuckDock a task agent starts runs without the desktop too', async () => {
  expect((await sandboxEnv('desktop-task', 0, null)).DUCKDOCK_NO_DIALOGS).toBe('1');
});

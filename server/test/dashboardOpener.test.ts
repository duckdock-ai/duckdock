import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OWNER_ONLY = 0o600;
const PERMISSION_BITS = 0o777;

test('the browser is opened through a private redirect page, so the one-time code is never on a command line', async () => {
  const home = mkdtempSync(join(tmpdir(), 'duckdock-opener-'));
  const { openerPage } = await import('../src/platform/opener.js');
  const url = 'http://127.0.0.1:4931/open/secret-code';
  const page = openerPage(url, home);
  expect(page.startsWith(home)).toBe(true);
  expect(page).not.toContain('secret-code');
  expect(statSync(page).mode & PERMISSION_BITS).toBe(OWNER_ONLY);
  expect(readFileSync(page, 'utf8')).toContain(url);
});

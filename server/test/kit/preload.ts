import { afterAll, afterEach, beforeEach } from 'bun:test';
import { copyFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REMOVE_ALSO_FILE } from './cleanup.js';
import { endDescendants, endStarted, keepOwn, markTest } from './process.js';
import { FILE_ROOT_PREFIX, RUN_ROOT_ENV, TEMPLATE_ENV } from './run.js';

const OWNER_ONLY = 0o700;
const root = mkdtempSync(join(process.env[RUN_ROOT_ENV] ?? tmpdir(), FILE_ROOT_PREFIX));
const home = join(root, 'home');
const temp = join(root, 'tmp');
mkdirSync(home, { mode: OWNER_ONLY });
mkdirSync(temp);
process.env.DUCKDOCK_HOME = home;
process.env.TMPDIR = temp;
const REMOVE_AFTER_EXIT = 'pid="$0"; root="$1"; while kill -0 "$pid" 2>/dev/null; do sleep 0.1; done; if [ -f "$root/$2" ]; then while IFS= read -r one; do rm -rf "$one"; done < "$root/$2"; fi; rm -rf "$root"';
const remover = Bun.spawn(['sh', '-c', REMOVE_AFTER_EXIT, String(process.pid), root, REMOVE_ALSO_FILE], { stdio: ['ignore', 'ignore', 'ignore'] });
remover.unref();
keepOwn(remover.pid);

const { DATABASE_FILE } = await import('../../src/db/connection.js');
const template = process.env[TEMPLATE_ENV];
if (template) copyFileSync(template, join(home, DATABASE_FILE));
const { openDatabase, setSetting } = await import('../../src/db.js');
openDatabase();
setSetting('service_terms_model', '');

beforeEach(() => { markTest(true); });
afterEach(() => {
  markTest(false);
  const left = endStarted(true);
  if (left.length) throw new Error(`the test left processes it started running: ${left.join('; ')}`);
});
afterAll(async () => {
  const started = endStarted(false);
  const left = await endDescendants();
  const named = [...started, ...left.map((one) => `${one.pid} ${one.command}`)];
  if (named.length) throw new Error(`the test file left processes running: ${named.join('; ')}`);
});

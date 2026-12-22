import { home, root } from './fileRoot.js';
import { afterAll, afterEach, beforeEach } from 'bun:test';
import { copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { takeBreaches } from './breaches.js';
import { REMOVE_ALSO_FILE } from './cleanup.js';
import { fenceNetwork } from './network.js';
import { endDescendants, endStarted, keepOwn, markTest } from './process.js';
import { TEMPLATE_ENV } from './run.js';

fenceNetwork();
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
  const breaches = takeBreaches();
  if (breaches.length) throw new Error(breaches.join('\n'));
});
afterAll(async () => {
  const started = endStarted(false);
  const left = await endDescendants();
  const named = [...started, ...left.map((one) => `${one.pid} ${one.command}`)];
  if (named.length) throw new Error(`the test file left processes running: ${named.join('; ')}`);
  const breaches = takeBreaches();
  if (breaches.length) throw new Error(breaches.join('\n'));
});

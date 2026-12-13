import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DESKTOP, SERVER_ENTRY, WEB_DIST, buildInterface, bundleApp, run } from './steps.js';

const DEV_HOME = join(tmpdir(), 'duckdock-desktop-dev');
const home = process.env.DUCKDOCK_HOME ?? DEV_HOME;

await buildInterface();
await bundleApp();
console.log(`desktop: data folder ${home}`);
await run(process.execPath, [join(DESKTOP, 'node_modules', 'electron', 'cli.js'), DESKTOP], DESKTOP, {
  DUCKDOCK_HOME: home,
  DUCKDOCK_DESKTOP_BUN: process.execPath,
  DUCKDOCK_DESKTOP_ENTRY: SERVER_ENTRY,
  DUCKDOCK_DESKTOP_WEB_DIST: WEB_DIST,
});

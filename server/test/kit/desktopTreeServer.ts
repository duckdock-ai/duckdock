import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { NEWER_DATA_EXIT } from '../../src/db/migrate.js';
import { PORT_TAKEN_EXIT, noteListening } from '../../src/platform/listening.js';

const asked = Number(process.env.DUCKDOCK_PORT);
const home = process.env.DUCKDOCK_HOME;
const helperFile = process.env.DUCKDOCK_FAKE_HELPER;
if (Number.isNaN(asked) || !home || !helperFile) throw new Error('the tree server needs DUCKDOCK_PORT, DUCKDOCK_HOME and DUCKDOCK_FAKE_HELPER');
const HELPER_SECONDS = '300';

if (process.env.DUCKDOCK_FAKE_NEWER) { console.error('this database was written by a newer DuckDock'); process.exit(NEWER_DATA_EXIT); }
const helper = spawn('sleep', [HELPER_SECONDS], { stdio: 'ignore' });
writeFileSync(helperFile, String(helper.pid));
if (process.env.DUCKDOCK_FAKE_STUBBORN) process.on('SIGTERM', () => console.log('tree server ignores SIGTERM'));
const serve = () => Bun.serve({ hostname: '127.0.0.1', port: asked, fetch: () => Response.json({ ok: true }) });
const served = (() => { try { return serve(); } catch { helper.kill(); return process.exit(PORT_TAKEN_EXIT); } })();
noteListening(home, served.port ?? asked);
console.log(`tree server listening on ${served.port}`);
console.error('tree server error line');

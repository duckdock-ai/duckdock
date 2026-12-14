import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const port = Number(process.env.DUCKDOCK_PORT);
const helperFile = process.env.DUCKDOCK_FAKE_HELPER;
if (!port || !helperFile) throw new Error('the tree server needs DUCKDOCK_PORT and DUCKDOCK_FAKE_HELPER');
const HELPER_SECONDS = '300';

const helper = spawn('sleep', [HELPER_SECONDS], { stdio: 'ignore' });
writeFileSync(helperFile, String(helper.pid));
if (process.env.DUCKDOCK_FAKE_STUBBORN) process.on('SIGTERM', () => console.log('tree server ignores SIGTERM'));
Bun.serve({ hostname: '127.0.0.1', port, fetch: () => Response.json({ ok: true }) });
console.log(`tree server listening on ${port}`);

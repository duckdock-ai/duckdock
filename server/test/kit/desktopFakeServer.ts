import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { noteListening } from '../../src/platform/listening.js';

const home = process.env.DUCKDOCK_HOME;
const asked = Number(process.env.DUCKDOCK_PORT);
const workFile = process.env.DUCKDOCK_FAKE_WORK;
const pidFile = process.env.DUCKDOCK_FAKE_PID;
if (!home || Number.isNaN(asked) || !workFile || !pidFile) throw new Error('the fake server needs DUCKDOCK_HOME, DUCKDOCK_PORT, DUCKDOCK_FAKE_WORK and DUCKDOCK_FAKE_PID');
writeFileSync(pidFile, String(process.pid));
const KEY_FILE = join(home, 'local.key');
if (!existsSync(KEY_FILE)) writeFileSync(KEY_FILE, crypto.randomUUID());
const NO_WORK = JSON.stringify({ tasks: [], lead_turns: 0 });
const UNAUTHORIZED = 401;
const FAKE_BROWSER_CREDENTIAL = 'browser-credential-of-the-fake';

const served = Bun.serve({
  hostname: '127.0.0.1',
  port: asked,
  fetch: (request) => {
    const path = new URL(request.url).pathname;
    if (path === '/readyz') return Response.json({ ok: true });
    if (path === '/api/session/local') return request.json().then((given: { key?: string }) => (given.key === readFileSync(KEY_FILE, 'utf8').trim()
      ? Response.json({ ok: true }, { headers: { 'set-cookie': `duckdock_local=${FAKE_BROWSER_CREDENTIAL}; Path=/; HttpOnly; SameSite=Strict` } })
      : Response.json({ error: 'sign in' }, { status: UNAUTHORIZED })));
    if (path !== '/api/commands/agent.working') return new Response('interface');
    if (request.headers.get('x-duckdock-local') !== readFileSync(KEY_FILE, 'utf8').trim()) return Response.json({ error: 'sign in' }, { status: UNAUTHORIZED });
    return Response.json({ output: JSON.parse(existsSync(workFile) ? readFileSync(workFile, 'utf8') : NO_WORK) });
  },
});
noteListening(home, served.port ?? asked);
console.log(`fake server listening on ${served.port}`);

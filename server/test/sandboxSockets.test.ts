import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { platform, tmpdir } from 'node:os';
import { join } from 'node:path';
import { SEALED } from '../src/agents/adapters/duckdock/bwrapRun.js';
import { BWRAP_RUNNER, bwrapReady } from '../src/agents/adapters/duckdock/linuxSandbox.js';
import { confined, seatbeltProfile } from '../src/agents/adapters/duckdock/sandbox.js';
import type { Isolation } from '../src/agents/adapters/types.js';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'sockets-test-')));
const work = join(root, 'work');
const scratch = join(root, 'scratch');
const service = join(root, 'service.sock');
const other = join(root, 'other.sock');
for (const folder of [work, scratch]) mkdirSync(folder, { recursive: true });
const isolationWith = (sockets: string[]): Isolation => ({ write: [work, scratch], read: [work], denyRead: [], denyWrite: [], local: { any: false, ports: [], never: [], sockets } });
const PROXY_THAT_IS_NEVER_DIALED = 'http://127.0.0.1:38917';

const servers: Server[] = [];
beforeAll(async () => {
  for (const path of [service, other]) {
    const server = createServer((client) => client.end('hello'));
    await new Promise<void>((done) => server.listen(path, done));
    servers.push(server);
  }
});
afterAll(() => { for (const server of servers) server.close(); rmSync(root, { recursive: true, force: true }); });

const reach = (path: string) => `'${process.execPath}' -e "require('net').connect('${path}').on('connect',()=>{console.log('reached');process.exit(0)}).on('error',(e)=>{console.log(e.code);process.exit(0)})"`;
function reached(path: string, sockets: string[], env: Record<string, string> = {}): string {
  const how = confined(reach(path), isolationWith(sockets), 'local');
  const ran = spawnSync(how.file, how.args, { cwd: work, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: root, TMPDIR: scratch, ...env } });
  return `${ran.stdout}${ran.stderr}`.trim();
}

test('the macOS profile lets a run connect to no unix socket but the ones granted', () => {
  const closed = seatbeltProfile(isolationWith([]), 'local');
  expect(closed.rules).toContain('(deny network-outbound (remote unix-socket))');
  expect(closed.rules.filter((rule) => rule.includes('unix-socket') && rule.startsWith('(allow'))).toEqual([]);
  const granted = seatbeltProfile(isolationWith([service]), 'open');
  expect(granted.rules.at(-1)).toContain('(remote unix-socket (path-literal (param');
  expect(granted.values.map(([, value]) => value)).toContain(service);
});

describe.skipIf(platform() !== 'darwin' && !(platform() === 'linux' && bwrapReady()))('a command in the sandbox', () => {
  test('cannot reach a unix socket of this machine', () => {
    expect(reached(service, [])).not.toContain('reached');
  });

  test('reaches a granted socket and still no other', () => {
    expect(reached(service, [service])).toBe('reached');
    if (platform() === 'darwin') expect(reached(other, [service])).not.toContain('reached');
  });

  test('cannot reach a unix socket when its network goes through the proxy either', () => {
    expect(reached(service, [], { HTTP_PROXY: PROXY_THAT_IS_NEVER_DIALED })).not.toContain('reached');
  });
});

describe.skipIf(platform() !== 'linux')('the sealed shell on Linux, with or without bubblewrap', () => {
  const sealedRun = (command: string) => { const ran = spawnSync(process.execPath, [BWRAP_RUNNER, SEALED, command], { encoding: 'utf8' }); return `${ran.stdout}${ran.stderr}`.trim(); };
  test('runs the command and refuses it every unix socket', () => {
    expect(sealedRun('echo works')).toBe('works');
    expect(sealedRun(reach(service))).not.toContain('reached');
  });
});

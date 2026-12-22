import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { platform } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { BWRAP_RUNNER, bwrapArgs, bwrapReady } from '../src/agents/adapters/duckdock/linuxSandbox.js';
import { isolationOf } from '../src/flows/policy.js';
import { startProxy } from '../src/agents/adapters/duckdock/proxy.js';
import { sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';
import { scopeOf } from '../src/agents/adapters/duckdock/scope.js';
import { shellTools, type ShellPlace } from '../src/agents/adapters/duckdock/shellTool.js';
import type { Isolation } from '../src/agents/adapters/types.js';
import { scratch as scratchFolder } from './kit/temp.js';

const onLinux = platform() === 'linux';
const root = realpathSync(scratchFolder('bwrap-test'));
const work = join(root, 'work');
const scratch = join(root, 'scratch');
const secrets = join(root, 'secrets');
const hooks = join(work, '.git', 'hooks');
const outside = join(root, 'outside.txt');
for (const folder of [work, scratch, secrets, hooks]) mkdirSync(folder, { recursive: true });
writeFileSync(join(secrets, 'key'), 'secret');
writeFileSync(join(root, 'token'), 'token');
const isolation: Isolation = { write: [work, scratch], read: [work], denyRead: [secrets, join(root, 'token')], denyWrite: [hooks], local: { any: false, ports: [], never: [], sockets: [] } };
afterAll(() => rmSync(root, { recursive: true, force: true }));

const placeOf = (proxy: string | null): ShellPlace => ({ scope: scopeOf(work, [], scratch), env: { PATH: process.env.PATH ?? '' }, isolation, proxy });
async function bash(place: ShellPlace, command: string) {
  const shell = shellTools(place);
  const tool = shell.tools[0];
  if (!tool) throw new Error('Bash');
  try { return await tool.run(tool.input.parse({ command }), new AbortController().signal); } finally { shell.close(); }
}

test('bubblewrap gets the whole disk read-only, hidden places masked, the working copy writable and its hooks read-only', () => {
  const args = bwrapArgs(isolation, 'local');
  expect(args.slice(0, 7)).toEqual(['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc']);
  expect(args.join(' ')).toContain(`--bind ${work} ${work}`);
  expect(args.indexOf(`${hooks}`)).toBeGreaterThan(args.indexOf(work));
  expect(args).toContain('--unshare-net');
  expect(bwrapArgs(isolation, 'open')).not.toContain('--unshare-net');
});

function importedBy(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen;
  seen.add(file);
  for (const [, target] of readFileSync(file, 'utf8').matchAll(/from '(\.{1,2}\/[^']+)\.js'/g)) importedBy(resolve(dirname(file), `${target}.ts`), seen);
  return seen;
}

test('the runner of the sandbox and every module it imports stay readable when the server lives in the home folder', () => {
  const home = dirname(dirname(dirname(BWRAP_RUNNER)));
  const placed = isolationOf({ worktree: work, repo: work, home: root, scratch, readOnly: false, user: home, runtime: [], branch: null, local: { any: false, ports: [], never: [], sockets: [] } });
  const modules = [...importedBy(BWRAP_RUNNER)];
  expect(modules.length).toBeGreaterThan(1);
  for (const module of modules) expect(placed.denyRead.filter((hidden) => module === hidden || module.startsWith(`${hidden}/`))).toEqual([]);
  expect(placed.denyRead.length).toBeGreaterThan(0);
});

test('the DuckDock runtime has a sandbox on macOS, and on Linux only when bubblewrap runs', () => {
  if (platform() === 'darwin') expect(sandboxReady()).toBe(true);
  if (onLinux) expect(sandboxReady()).toBe(bwrapReady());
});

describe.skipIf(!onLinux || !bwrapReady())('the shell in a bubblewrap sandbox', () => {
  test('writes only where the run may, and cannot read what is hidden', async () => {
    const place = placeOf(null);
    expect(await bash(place, 'echo made > made.txt && cat made.txt')).toEqual({ text: 'made' });
    expect(readFileSync(join(work, 'made.txt'), 'utf8')).toBe('made\n');
    expect((await bash(place, `echo x > ${outside}`)).isError).toBe(true);
    expect((await bash(place, `echo x > ${hooks}/pre-commit`)).isError).toBe(true);
    expect((await bash(place, `cat ${secrets}/key`)).isError).toBe(true);
    expect(await bash(place, `cat ${root}/token 2>/dev/null; echo end`)).toEqual({ text: 'end' });
    expect(await bash(place, 'echo $TMPDIR && touch "$TMPDIR/t" && echo ok')).toEqual({ text: `${scratch}\nok` });
  });

  test('reaches the network only through the proxy, which asks about each host', async () => {
    const site = createServer((_req, res) => res.end('hello from the host'));
    await new Promise<void>((done) => site.listen(0, '127.0.0.1', done));
    const address = site.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const asked: string[] = [];
    const proxy = await startProxy(async (host) => { asked.push(host); return { allow: true }; });
    try {
      const place = placeOf(proxy.url);
      const direct = await bash(place, `exec 3<>/dev/tcp/127.0.0.1/${port} && echo reached`);
      expect(direct.isError).toBe(true);
      const proxyPort = new URL(proxy.url).port;
      const viaProxy = await bash(place, `exec 3<>/dev/tcp/127.0.0.1/${proxyPort} && printf 'GET http://127.0.0.1:${port}/ HTTP/1.1\\r\\nHost: 127.0.0.1:${port}\\r\\nConnection: close\\r\\n\\r\\n' >&3 && cat <&3`);
      expect(viaProxy.text).toContain('hello from the host');
      expect(asked).toEqual([`127.0.0.1:${port}`, `localhost:${port}`]);
    } finally {
      proxy.close();
      site.close();
    }
  });
});

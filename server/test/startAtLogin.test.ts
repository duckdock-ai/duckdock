import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, readdirSync, realpathSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LOGIN_STARTS, installRootOf, launchRootOf, runningPid, RUN_FILE, type Launch } from '../src/admin/startAtLogin.js';
import { checksumOf, pointCurrent, pruneVersions } from '../../cli/src/lib/bundle.js';

const work = realpathSync(mkdtempSync(join(tmpdir(), 'duckdock-start-at-login-')));
afterAll(() => rmSync(work, { recursive: true, force: true }));

const launch: Launch = {
  program: join(work, 'My Programs', 'bun'),
  args: [join(work, 'app "x"', 'cli', 'bin', 'duckdock.mjs'), 'server', 'run'],
  cwd: join(work, 'app'),
  env: { DUCKDOCK_HOME: join(work, 'home'), DUCKDOCK_PORT: '4555', PATH: '/usr/bin:/bin' },
  logs: { out: join(work, 'out.log'), err: join(work, 'err.log') },
  profile: 'trial',
};

function written(kind: string) {
  const make = LOGIN_STARTS[kind === 'launchd' ? 'darwin' : kind === 'systemd' ? 'linux' : 'win32'];
  if (!make) throw new Error(`no ${kind}`);
  const text = make('trial', join(work, 'home')).definition(launch);
  const file = join(work, 'generated', kind);
  mkdirSync(join(work, 'generated'), { recursive: true });
  writeFileSync(file, text);
  return readFileSync(file, 'utf8');
}

test('the launchd agent starts the command at load, keeps it alive and escapes every value', () => {
  const plist = written('launchd');
  expect(plist).toContain('<key>Label</key><string>ai.duckdock.server.trial</string>');
  expect(plist).toContain(`<string>${launch.program}</string><string>${join(work, 'app &quot;x&quot;', 'cli', 'bin', 'duckdock.mjs')}</string><string>server</string><string>run</string>`);
  expect(plist).toContain('<key>RunAtLoad</key><true/>');
  expect(plist).toContain('<key>KeepAlive</key><true/>');
  expect(plist).toContain('<key>DUCKDOCK_PORT</key><string>4555</string>');
});

test('the systemd unit quotes a path with spaces and restarts the server', () => {
  const unit = written('systemd');
  expect(unit).toContain(`ExecStart="${launch.program}" "${join(work, 'app \\"x\\"', 'cli', 'bin', 'duckdock.mjs')}" server run`);
  expect(unit).toContain('Environment="DUCKDOCK_PORT=4555"');
  expect(unit).toContain('Restart=always');
  expect(unit).toContain('WantedBy=default.target');
});

test('the Windows script sets the environment and runs the command hidden, waiting for it', () => {
  const script = written('windows');
  expect(script).toContain(`env("DUCKDOCK_PORT") = "4555"`);
  expect(script).toContain(`shell.CurrentDirectory = "${launch.cwd}"`);
  expect(script).toContain(`WScript.Quit shell.Run("""${launch.program}"" ""${join(work, 'app "x"', 'cli', 'bin', 'duckdock.mjs').replaceAll('"', '""')}"" ""server"" ""run""", 0, True)`);
  expect(script.split('\r\n').length).toBeGreaterThan(3);
});

test('a running server is known by the pid its runner wrote, and a dead one is not', () => {
  const home = join(work, 'pid-home');
  mkdirSync(home, { recursive: true });
  expect(runningPid(home)).toBeNull();
  writeFileSync(join(home, RUN_FILE), JSON.stringify({ pid: process.pid }));
  expect(runningPid(home)).toBe(process.pid);
  writeFileSync(join(home, RUN_FILE), JSON.stringify({ pid: 2_147_483_000 }));
  expect(runningPid(home)).toBeNull();
});

test('an installed copy starts through the current link, so an update does not change the service', () => {
  const root = join(work, 'install');
  mkdirSync(join(root, 'versions', '0.1.0', 'cli'), { recursive: true });
  symlinkSync(join('versions', '0.1.0'), join(root, 'current'));
  expect(installRootOf(join(root, 'versions', '0.1.0'))).toBe(root);
  expect(launchRootOf(join(root, 'current'))).toBe(join(root, 'current'));
  expect(installRootOf(join(work, 'app'))).toBeNull();
});

test('an update points current at the new version and keeps one earlier version', () => {
  const root = join(work, 'update');
  for (const version of ['0.1.0', '0.2.0', '0.3.0']) mkdirSync(join(root, 'versions', version), { recursive: true });
  pointCurrent(root, '0.2.0');
  pointCurrent(root, '0.3.0');
  expect(readlinkSync(join(root, 'current'))).toBe(join('versions', '0.3.0'));
  pruneVersions(root, '0.3.0');
  const left = readdirSync(join(root, 'versions'));
  expect(left).toHaveLength(2);
  expect(left).toContain('0.3.0');
});

test('the checksum of the bundle is read from the release list, with or without the binary mark', () => {
  const sums = 'abc123  DuckDock-Linux.AppImage\nDEF456 *DuckDock-source.tar.gz\n';
  expect(checksumOf(sums, 'DuckDock-source.tar.gz')).toBe('def456');
  expect(checksumOf(sums, 'missing.tar.gz')).toBeNull();
});

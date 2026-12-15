import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect, createServer, type Server, type Socket } from 'node:net';
import { constants, tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { program } from './programs.js';
import { sealUnixSockets } from './unixSeal.js';

export const BWRAP_MODE = 'bwrap-run';
const LOOPBACK = '127.0.0.1';
const LOOPBACK_NAMES = new Set([LOOPBACK, 'localhost']);
const SIGNAL_EXIT_BASE = 128;
const FAILED = 1;
const NETWORK_OFF = '--unshare-net';
const SOCKET_NAME = 'proxy.sock';
const PASSED_SIGNALS = ['SIGTERM', 'SIGINT', 'SIGHUP'] as const;
export const SEALED = 'seal';
const OPEN = 'open';
type Sockets = typeof SEALED | typeof OPEN;
const socketsOf = (word: string): Sockets => (word === OPEN ? OPEN : SEALED);

function joined(client: Socket, upstream: Socket) {
  client.pipe(upstream).pipe(client);
  client.on('error', () => upstream.destroy());
  upstream.on('error', () => client.destroy());
}

const relay = (open: () => Socket): Server => createServer((client) => joined(client, open()));

function proxyPort(): number | null {
  const url = URL.parse(process.env.HTTP_PROXY ?? '');
  const port = Number(url?.port);
  return url && LOOPBACK_NAMES.has(url.hostname) && port > 0 ? port : null;
}

function finish(child: ChildProcess, done: () => void) {
  for (const signal of PASSED_SIGNALS) process.on(signal, () => child.kill(signal));
  child.on('error', (error) => { process.stderr.write(`${error.message}\n`); done(); process.exit(FAILED); });
  child.on('exit', (code, signal) => {
    done();
    process.exit(code ?? (signal ? SIGNAL_EXIT_BASE + constants.signals[signal] : FAILED));
  });
}

const shellOf = (sockets: Sockets, command: string, self: string[]): string[] => (sockets === SEALED ? [program('self'), ...self, SEALED, command] : [program('bash'), '-c', command]);
function ownFiles(self: string[]): string[] {
  const own = program('self');
  return ['--ro-bind', own, own, ...self.filter((part) => isAbsolute(part)).flatMap((file) => ['--ro-bind', file, file])];
}

function outer(sockets: Sockets, command: string, bwrap: string[], self: string[]) {
  const port = bwrap.includes(NETWORK_OFF) ? proxyPort() : null;
  if (port === null) {
    finish(spawn(program('bwrap'), [...bwrap, ...ownFiles(self), '--', ...shellOf(sockets, command, self)], { stdio: 'inherit' }), () => undefined);
    return;
  }
  const folder = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'bwrap-'));
  const socket = join(folder, SOCKET_NAME);
  const server = relay(() => connect(port, LOOPBACK));
  server.listen(socket, () => {
    const inside = ['--ro-bind', folder, folder, ...ownFiles(self)];
    const child = spawn(program('bwrap'), [...bwrap, ...inside, '--', program('self'), ...self, 'inner', sockets, socket, String(port), command], { stdio: 'inherit' });
    finish(child, () => { server.close(); rmSync(folder, { recursive: true, force: true }); });
  });
}

function inner(sockets: Sockets, socket: string, port: number, command: string, self: string[]) {
  const server = relay(() => connect(socket));
  server.listen(port, LOOPBACK, () => {
    const [file = '', ...args] = shellOf(sockets, command, self);
    finish(spawn(file, args, { stdio: 'inherit' }), () => server.close());
  });
}

function sealed(command: string) {
  try { sealUnixSockets(); } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(FAILED);
  }
  finish(spawn(program('bash'), ['-c', command], { stdio: 'inherit' }), () => undefined);
}

export function runBwrap(argv: string[], self: string[]) {
  const [mode, ...rest] = argv;
  if (mode === 'outer') { const [sockets = '', command = '', ...bwrap] = rest; outer(socketsOf(sockets), command, bwrap, self); return; }
  if (mode === 'inner') { const [sockets = '', socket = '', port = '', command = ''] = rest; inner(socketsOf(sockets), socket, Number(port), command, self); return; }
  if (mode === SEALED) { sealed(rest[0] ?? ''); return; }
  process.stderr.write(`usage: ${BWRAP_MODE} outer <seal|open> <command> <bwrap args…> | inner <seal|open> <socket> <port> <command> | seal <command>\n`);
  process.exit(FAILED);
}

if (import.meta.main) runBwrap(process.argv.slice(2), [process.argv[1] ?? '']);

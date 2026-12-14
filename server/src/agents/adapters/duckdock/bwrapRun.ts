import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect, createServer, type Server, type Socket } from 'node:net';
import { constants, tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { program } from './programs.js';

export const BWRAP_MODE = 'bwrap-run';
const LOOPBACK = '127.0.0.1';
const LOOPBACK_NAMES = new Set([LOOPBACK, 'localhost']);
const SIGNAL_EXIT_BASE = 128;
const FAILED = 1;
const NETWORK_OFF = '--unshare-net';
const SOCKET_NAME = 'proxy.sock';
const PASSED_SIGNALS = ['SIGTERM', 'SIGINT', 'SIGHUP'] as const;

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

function outer(command: string, bwrap: string[], self: string[]) {
  const port = bwrap.includes(NETWORK_OFF) ? proxyPort() : null;
  if (port === null) {
    finish(spawn(program('bwrap'), [...bwrap, '--', program('bash'), '-c', command], { stdio: 'inherit' }), () => undefined);
    return;
  }
  const folder = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'bwrap-'));
  const socket = join(folder, SOCKET_NAME);
  const server = relay(() => connect(port, LOOPBACK));
  server.listen(socket, () => {
    const files = self.filter((part) => isAbsolute(part)).flatMap((file) => ['--ro-bind', file, file]);
    const own = program('self');
    const inside = ['--ro-bind', folder, folder, '--ro-bind', own, own, ...files];
    const child = spawn(program('bwrap'), [...bwrap, ...inside, '--', own, ...self, 'inner', socket, String(port), command], { stdio: 'inherit' });
    finish(child, () => { server.close(); rmSync(folder, { recursive: true, force: true }); });
  });
}

function inner(socket: string, port: number, command: string) {
  const server = relay(() => connect(socket));
  server.listen(port, LOOPBACK, () => finish(spawn(program('bash'), ['-c', command], { stdio: 'inherit' }), () => server.close()));
}

export function runBwrap(argv: string[], self: string[]) {
  const [mode, ...rest] = argv;
  if (mode === 'outer') { const [command = '', ...bwrap] = rest; outer(command, bwrap, self); return; }
  if (mode === 'inner') { const [socket = '', port = '', command = ''] = rest; inner(socket, Number(port), command); return; }
  process.stderr.write(`usage: ${BWRAP_MODE} outer <command> <bwrap args…> | inner <socket> <port> <command>\n`);
  process.exit(FAILED);
}

if (import.meta.main) runBwrap(process.argv.slice(2), [process.argv[1] ?? '']);

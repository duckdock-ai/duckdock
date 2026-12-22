import { existsSync, readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runBounded } from '../platform/shell.js';

const ASK_TIMEOUT_MS = 3000;
const KNOCK_TIMEOUT_MS = 500;
const LISTED_PORT = /^n.*:(\d+)$/;
const LOOPBACKS = ['127.0.0.1', '::1'];
const LISTER = 'lsof';
const PROC = '/proc';
const PROC_TABLES = ['net/tcp', 'net/tcp6'];
const TCP_LISTEN = '0A';
const HEX = 16;
const SOCKET_LINK = /^socket:\[(\d+)\]$/;
const GROUP_FIELD = 2;

export function portsListed(output: string): number[] {
  const ports = output.split('\n').flatMap((line) => { const found = LISTED_PORT.exec(line.trim()); return found ? [Number(found[1])] : []; });
  return [...new Set(ports)].sort((a, b) => a - b);
}

export function listeningInodes(table: string): Map<string, number> {
  const found = new Map<string, number>();
  for (const line of table.split('\n').slice(1)) {
    const fields = line.trim().split(/\s+/);
    const [, local, , state, , , , , , inode] = fields;
    const port = local?.split(':')[1];
    if (state === TCP_LISTEN && port && inode) found.set(inode, Number.parseInt(port, HEX));
  }
  return found;
}

const readOr = (read: () => string): string => { try { return read(); } catch { return ''; } };
const groupOf = (stat: string): number => Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[GROUP_FIELD]);
function socketsOf(pid: string): string[] {
  const fds = join(PROC, pid, 'fd');
  const names = (() => { try { return readdirSync(fds); } catch { return []; } })();
  return names.flatMap((fd) => { const link = SOCKET_LINK.exec(readOr(() => readlinkSync(join(fds, fd)))); return link?.[1] ? [link[1]] : []; });
}

function procPorts(pgid: number): number[] {
  const listening = new Map<string, number>();
  for (const table of PROC_TABLES) for (const [inode, port] of listeningInodes(readOr(() => readFileSync(join(PROC, table), 'utf8')))) listening.set(inode, port);
  const pids = readdirSync(PROC).filter((name) => /^\d+$/.test(name) && groupOf(readOr(() => readFileSync(join(PROC, name, 'stat'), 'utf8'))) === pgid);
  const ports = pids.flatMap(socketsOf).flatMap((inode) => { const port = listening.get(inode); return port === undefined ? [] : [port]; });
  return [...new Set(ports)].sort((a, b) => a - b);
}

async function listerPorts(pgid: number): Promise<number[] | null> {
  const lister = Bun.which(LISTER);
  if (!lister) return null;
  try {
    const ran = await runBounded(lister, ['-b', '-nP', '-a', '-iTCP', '-sTCP:LISTEN', '-g', String(pgid), '-Fn'], { cwd: tmpdir(), env: process.env, timeoutMs: ASK_TIMEOUT_MS });
    return portsListed(ran.stdout);
  } catch { return null; }
}

const groupPorts = async (pgid: number): Promise<number[] | null> => (existsSync(join(PROC, PROC_TABLES[0] ?? '')) ? procPorts(pgid) : listerPorts(pgid));

const knock = (host: string, port: number) => new Promise<boolean>((resolve) => {
  const socket = new Socket();
  const done = (open: boolean) => { socket.destroy(); resolve(open); };
  socket.setTimeout(KNOCK_TIMEOUT_MS, () => done(false));
  socket.once('connect', () => done(true));
  socket.once('error', () => done(false));
  socket.connect(port, host);
});

export async function listeningPort(pgid: number, offered: number | undefined): Promise<number | null> {
  const ports = await groupPorts(pgid);
  if (ports) return offered !== undefined && ports.includes(offered) ? offered : ports[0] ?? null;
  if (offered === undefined) return null;
  for (const host of LOOPBACKS) if (await knock(host, offered)) return offered;
  return null;
}

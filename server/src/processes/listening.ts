import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { runBounded } from '../platform/shell.js';

const ASK_TIMEOUT_MS = 3000;
const KNOCK_TIMEOUT_MS = 500;
const LISTED_PORT = /^n.*:(\d+)$/;
const LOOPBACKS = ['127.0.0.1', '::1'];
const LISTER = 'lsof';

export function portsListed(output: string): number[] {
  const ports = output.split('\n').flatMap((line) => { const found = LISTED_PORT.exec(line.trim()); return found ? [Number(found[1])] : []; });
  return [...new Set(ports)].sort((a, b) => a - b);
}

async function groupPorts(pgid: number): Promise<number[] | null> {
  const lister = Bun.which(LISTER);
  if (!lister) return null;
  try {
    const ran = await runBounded(lister, ['-nP', '-a', '-iTCP', '-sTCP:LISTEN', '-g', String(pgid), '-Fn'], { cwd: tmpdir(), env: process.env, timeoutMs: ASK_TIMEOUT_MS });
    return portsListed(ran.stdout);
  } catch { return null; }
}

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

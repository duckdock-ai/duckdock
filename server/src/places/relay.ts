import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { connect, type Socket } from 'node:net';
import { join } from 'node:path';
import type { Program } from '../agents/adapters/types.js';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { LOOPBACK } from '../platform/http.js';
import { holdChild } from '../platform/serverStop.js';
import { m } from '../platform/i18n.js';
import { FRAME, carried, delivered, frame, frameReader, portBody } from './relayFrames.js';

export type RelayArch = 'x64' | 'arm64';
export type RelayLibc = 'glibc' | 'musl';
export interface RelayTarget { arch: RelayArch; libc: RelayLibc }

const RELAY_SOURCES = ['relayInside.ts', 'relayFrames.ts'];
const RELAY_FOLDER = join(DUCKDOCK_HOME, 'places', 'relay');
const HASH_CHARS = 12;

export class RelayUnavailable extends Error {}

const targetName = ({ arch, libc }: RelayTarget) => `bun-linux-${arch}${libc === 'musl' ? '-musl' : ''}` as const;
function sourcesHash(): string {
  const hash = createHash('sha256').update(Bun.version);
  for (const name of RELAY_SOURCES) hash.update(readFileSync(join(import.meta.dir, name)));
  return hash.digest('hex').slice(0, HASH_CHARS);
}

const building = new Map<string, Promise<string>>();
export function relayProgram(target: RelayTarget): Promise<string> {
  const key = targetName(target);
  const made = building.get(key) ?? built(target);
  building.set(key, made);
  made.catch(() => building.delete(key));
  return made;
}

async function built(target: RelayTarget): Promise<string> {
  let hash: string;
  try { hash = sourcesHash(); } catch { throw new RelayUnavailable(m().relayMissing); }
  const outfile = join(RELAY_FOLDER, `${targetName(target)}-${hash}`);
  if (existsSync(outfile)) return outfile;
  mkdirSync(RELAY_FOLDER, { recursive: true });
  const partial = `${outfile}.partial`;
  let result: Awaited<ReturnType<typeof Bun.build>>;
  try { result = await Bun.build({ entrypoints: [join(import.meta.dir, 'relayInside.ts')], compile: { target: targetName(target), outfile: partial } }); }
  catch (e) { throw new RelayUnavailable(m().relayNotBuilt(e instanceof Error ? e.message : String(e))); }
  if (!result.success) throw new RelayUnavailable(m().relayNotBuilt(result.logs.map(String).join('\n')));
  renameSync(partial, outfile);
  return outfile;
}

export interface RelaySession { reverse(port: number): Promise<void>; close(): void; ended(): boolean }

export function startRelay(program: Program): RelaySession {
  const child = spawn(program.file, program.args, { stdio: ['pipe', 'pipe', 'ignore'] });
  holdChild(child);
  const allowed = new Set<number>();
  const heard = new Map<number, () => void>();
  const live = new Map<number, Socket>();
  const send = (bytes: Buffer) => { if (child.stdin.writable) child.stdin.write(bytes); };
  child.stdin.on('error', () => undefined);
  const closeAll = () => { for (const socket of live.values()) socket.destroy(); live.clear(); };
  child.on('exit', closeAll);
  child.stdout.on('data', frameReader((one) => {
    const port = one.kind === FRAME.data || one.kind === FRAME.close ? 0 : one.body.readUInt16BE(0);
    if (one.kind === FRAME.listen) { heard.get(port)?.(); heard.delete(port); return; }
    if (one.kind !== FRAME.open) { delivered(live, one); return; }
    if (allowed.has(port)) carried(connect(port, LOOPBACK), one.id, live, send);
    else send(frame(FRAME.close, one.id));
  }));
  return {
    reverse: (port) => new Promise<void>((resolve, reject) => {
      allowed.add(port);
      heard.set(port, resolve);
      child.once('exit', () => reject(new RelayUnavailable(m().relayEnded)));
      send(frame(FRAME.listen, 0, portBody(port)));
    }),
    close: () => { closeAll(); child.kill(); },
    ended: () => child.exitCode !== null || child.signalCode !== null,
  };
}

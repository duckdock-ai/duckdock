import { createHash } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, stat, statfs, writeFile, type FileHandle } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { readJson } from '../platform/stored.js';

export const DOWNLOAD_CONNECTIONS = 8;
export const CHECKPOINT_MS = 5_000;
export const CONNECT_TIMEOUT_MS = 20_000;
export const READ_TIMEOUT_MS = 120_000;
export const NETWORK_ATTEMPTS = 4;
export const RETRY_DELAY_MAX_MS = 300_000;
export const RETRY_DELAY_BASE_MS = 1_000;
export const RELEASE_WAIT_MS = 60_000;
export const RELEASE_STEP_MS = 250;
export const DISK_RESERVE_BYTES = 1_073_741_824;
const MAX_REDIRECTS = 10;
const STATUS_PARTIAL = 206;
const STATUS_OK = 200;
const STATUS = { moved: 301, found: 302, seeOther: 303, temporary: 307, permanent: 308, timeout: 408, tooMany: 429, internal: 500, badGateway: 502, unavailable: 503, gatewayTimeout: 504, unauthorized: 401, forbidden: 403, notFound: 404 } as const;
const REDIRECTS = new Set<number>([STATUS.moved, STATUS.found, STATUS.seeOther, STATUS.temporary, STATUS.permanent]);
const TRANSIENT = new Set<number>([STATUS.timeout, STATUS.tooMany, STATUS.internal, STATUS.badGateway, STATUS.unavailable, STATUS.gatewayTimeout]);
const REFUSED = new Set<number>([STATUS.unauthorized, STATUS.forbidden]);
const SERIAL_FALLBACK = new Set<number>([STATUS.forbidden, STATUS.notFound]);
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
const CONTENT_RANGE = /^bytes (\d+)-(\d+)\/(\d+)$/;
const SECOND_MS = 1_000;
const AGENT = { 'user-agent': 'Mozilla/5.0 duckdock-local', 'accept-encoding': 'identity' };

export interface Source { url: string; dest: string; sha256: string }
export interface DownloadRun { partials: string; signal: AbortSignal; connections?: number; connectWithinMs?: number; onProgress?: (done: number, total: number) => void; onVerify?: () => void }
export type FailureReason = 'hash' | 'space' | 'network' | 'refused' | 'protocol' | 'insecure';
export class DownloadPaused extends Error {}
export class DownloadFailed extends Error {
  constructor(readonly reason: FailureReason, message: string, readonly detail: Record<string, string | number> = {}) { super(message); }
}

type Range = [number, number];
interface Remote { total: number; ranged: boolean; etag: string }
class HttpStatus extends Error { constructor(readonly status: number, readonly retryAfterMs: number) { super(`answered ${status}`); } }

const sidecarShape = z.object({ total: z.number(), etag: z.string(), sha256: z.string(), ranges: z.array(z.tuple([z.number().int(), z.number().int()])) });
const unread = (): string => '';
const absent = (): number => 0;
const notThere = (): boolean => false;
const checkpointLost = (): void => undefined;
const keyOf = (url: string) => createHash('sha256').update(url).digest('hex');
const connectWithin = (run: DownloadRun) => run.connectWithinMs ?? CONNECT_TIMEOUT_MS;
const covered = (ranges: Range[]) => ranges.reduce((sum, [a, b]) => sum + b - a, 0);

export function coalesce(ranges: Range[]): Range[] {
  const sorted = ranges.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: Range[] = [];
  for (const [a, b] of sorted) {
    const last = out.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
}

export function missing(total: number, have: Range[]): Range[] {
  const gaps: Range[] = [];
  let cursor = 0;
  for (const [a, b] of coalesce(have)) { if (a > cursor) gaps.push([cursor, a]); cursor = Math.max(cursor, b); }
  if (cursor < total) gaps.push([cursor, total]);
  return gaps;
}

export function split(gaps: Range[], connections: number): Range[] {
  const total = covered(gaps);
  const share = Math.max(1, Math.ceil(total / connections));
  return gaps.flatMap(([a, b]) => { const parts: Range[] = []; for (let at = a; at < b; at += share) parts.push([at, Math.min(b, at + share)]); return parts; });
}

function allowed(url: string): boolean {
  const parsed = URL.parse(url);
  if (!parsed || parsed.username || parsed.password) return false;
  return parsed.protocol === 'https:' || (parsed.protocol === 'http:' && LOOPBACK.has(parsed.hostname));
}

const retryAfter = (answer: Response): number => { const seconds = Number(answer.headers.get('retry-after')); return Number.isFinite(seconds) && seconds > 0 ? seconds * SECOND_MS : 0; };

interface Reach { signal: AbortSignal; connectWithinMs: number }

async function answerHeaders(at: string, headers: Record<string, string>, reach: Reach): Promise<Response> {
  const connecting = new AbortController();
  const timer = setTimeout(() => connecting.abort(new DOMException(`no answer from ${at} within ${reach.connectWithinMs} ms`, 'TimeoutError')), reach.connectWithinMs);
  try { return await fetch(at, { headers: { ...AGENT, ...headers }, redirect: 'manual', signal: AbortSignal.any([reach.signal, connecting.signal]) }); } finally { clearTimeout(timer); }
}

async function request(url: string, headers: Record<string, string>, reach: Reach): Promise<Response> {
  let at = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!allowed(at)) throw new DownloadFailed('insecure', `refusing ${at}: only https downloads are allowed`, { url: at });
    const answer = await answerHeaders(at, headers, reach);
    const next = answer.headers.get('location');
    if (!REDIRECTS.has(answer.status) || !next) return answer;
    await answer.body?.cancel();
    at = new URL(next, at).href;
  }
  throw new DownloadFailed('protocol', `too many redirects from ${url}`, { url });
}

const strongEtag = (answer: Response) => { const tag = answer.headers.get('etag') ?? ''; return tag.startsWith('"') && tag.endsWith('"') ? tag : ''; };

async function probe(url: string, reach: Reach): Promise<Remote> {
  const answer = await request(url, { range: 'bytes=0-0' }, reach);
  await answer.body?.cancel();
  if (REFUSED.has(answer.status)) throw new DownloadFailed('refused', `${new URL(url).host} refused the download (${answer.status})`, { host: new URL(url).host, status: answer.status });
  if (answer.status === STATUS_PARTIAL) {
    const match = CONTENT_RANGE.exec(answer.headers.get('content-range') ?? '');
    if (!match) throw new DownloadFailed('protocol', 'the server answered a byte range it did not describe');
    return { total: Number(match[3]), ranged: true, etag: strongEtag(answer) };
  }
  if (answer.status !== STATUS_OK) throw new HttpStatus(answer.status, retryAfter(answer));
  return { total: Number(answer.headers.get('content-length') ?? 0), ranged: false, etag: strongEtag(answer) };
}

async function loadSidecar(side: string, part: string, remote: Remote, sha256: string): Promise<Range[]> {
  if (!remote.etag && !sha256) return [];
  const text = await readFile(side, 'utf8').catch(unread);
  const kept = readJson(text, sidecarShape);
  const size = await stat(part).then((s) => s.size).catch(absent);
  if (!kept || kept.total !== remote.total || kept.etag !== remote.etag || kept.sha256 !== sha256) return [];
  if (kept.ranges.some(([a, b]) => a < 0 || b <= a || b > Math.min(size, remote.total))) return [];
  return coalesce(kept.ranges);
}

async function saveSidecar(side: string, handle: FileHandle, remote: Remote, sha256: string, ranges: Range[]): Promise<void> {
  await handle.sync();
  const temporary = `${side}.next`;
  await writeFile(temporary, JSON.stringify({ total: remote.total, etag: remote.etag, sha256, ranges }));
  await rename(temporary, side);
}

function checkRange(answer: Response, start: number, end: number, remote: Remote): void {
  const match = CONTENT_RANGE.exec(answer.headers.get('content-range') ?? '');
  if (answer.status !== STATUS_PARTIAL || !match) throw new DownloadFailed('protocol', 'the server did not honour the requested byte range');
  if (Number(match[1]) !== start || Number(match[2]) !== end - 1 || Number(match[3]) !== remote.total) throw new DownloadFailed('protocol', 'the server sent a different byte range or file size');
  const length = answer.headers.get('content-length');
  if (length !== null && Number(length) !== end - start) throw new DownloadFailed('protocol', 'the byte range length does not match its bounds');
  if ((answer.headers.get('content-encoding') ?? 'identity').toLowerCase() !== 'identity') throw new DownloadFailed('protocol', 'the server compressed a byte range');
  if (remote.etag && strongEtag(answer) !== remote.etag) throw new DownloadFailed('protocol', 'the file changed on the server during the download');
}

interface Writer { handle: FileHandle; record: (start: number, end: number) => void; signal: AbortSignal; connectWithinMs: number }

async function pump(answer: Response, writer: Writer, start: number, end: number | null): Promise<number> {
  const reader = answer.body?.getReader();
  if (!reader) throw new DownloadFailed('protocol', 'the server sent no body');
  let position = start;
  for (;;) {
    const idle = setTimeout(() => void reader.cancel(), READ_TIMEOUT_MS);
    const { done, value } = await reader.read().finally(() => clearTimeout(idle));
    if (done) break;
    if (writer.signal.aborted) { await reader.cancel(); throw new DownloadPaused('paused'); }
    if (end !== null && position + value.byteLength > end) throw new DownloadFailed('protocol', 'the byte range body is longer than its bounds');
    await writer.handle.write(value, 0, value.byteLength, position);
    writer.record(position, position + value.byteLength);
    position += value.byteLength;
  }
  return position;
}

async function readRange(url: string, remote: Remote, range: Range, writer: Writer): Promise<void> {
  const [start, end] = range;
  const headers: Record<string, string> = { range: `bytes=${start}-${end - 1}` };
  if (remote.etag) headers['if-range'] = remote.etag;
  const answer = await request(url, headers, writer);
  if (TRANSIENT.has(answer.status) || SERIAL_FALLBACK.has(answer.status)) { await answer.body?.cancel(); throw new HttpStatus(answer.status, retryAfter(answer)); }
  checkRange(answer, start, end, remote);
  const reached = await pump(answer, writer, start, end);
  if (reached < end) throw new TypeError(`the connection closed ${end - reached} bytes early`);
}

const isTransient = (error: unknown) => (error instanceof HttpStatus && TRANSIENT.has(error.status)) || (error instanceof TypeError) || (error instanceof DOMException && error.name === 'TimeoutError');

async function wait(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) throw new DownloadPaused('paused');
  await new Promise<void>((resolve) => { const timer = setTimeout(resolve, ms); signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true }); });
  if (signal.aborted) throw new DownloadPaused('paused');
}

interface Transfer { source: Source; remote: Remote; part: string; side: string; have: Range[]; report: (have: Range[]) => void }

const stoppedBySibling = (error: unknown, sibling: AbortSignal) => sibling.aborted && (error instanceof DownloadPaused || (error instanceof DOMException && error.name === 'AbortError'));

async function attempt(transfer: Transfer, handle: FileHandle, connections: number, run: DownloadRun): Promise<unknown[]> {
  const gaps = missing(transfer.remote.total, transfer.have);
  const local = new AbortController();
  const signal = AbortSignal.any([run.signal, local.signal]);
  const record = (start: number, end: number) => { transfer.have = coalesce([...transfer.have, [start, end]]); transfer.report(transfer.have); };
  const errors: unknown[] = [];
  let saved = covered(transfer.have);
  let saving: Promise<void> = Promise.resolve();
  const save = () => { const ranges = transfer.have; saving = saving.then(() => saveSidecar(transfer.side, handle, transfer.remote, transfer.source.sha256, ranges)).catch(checkpointLost); return saving; };
  const checkpoint = setInterval(() => { if (covered(transfer.have) > saved) { saved = covered(transfer.have); void save(); } }, CHECKPOINT_MS);
  const ranges = split(gaps, connections);
  let next = 0;
  const worker = async () => {
    for (let range = ranges[next++]; range; range = ranges[next++]) {
      try { await readRange(transfer.source.url, transfer.remote, range, { handle, record, signal, connectWithinMs: connectWithin(run) }); } catch (error) { if (!stoppedBySibling(error, local.signal)) errors.push(error); local.abort(); return; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(connections, ranges.length) }, worker));
  clearInterval(checkpoint);
  await saving;
  await saveSidecar(transfer.side, handle, transfer.remote, transfer.source.sha256, transfer.have);
  return errors;
}

async function fetchRanged(transfer: Transfer, run: DownloadRun): Promise<void> {
  const handle = await open(transfer.part, transfer.have.length ? 'r+' : 'w+');
  let connections = run.connections ?? DOWNLOAD_CONNECTIONS;
  let failures = 0;
  try {
    await handle.truncate(transfer.remote.total);
    for (;;) {
      const before = covered(transfer.have);
      const errors = await attempt(transfer, handle, connections, run);
      if (run.signal.aborted) throw new DownloadPaused('paused');
      if (!errors.length && covered(transfer.have) === transfer.remote.total) return;
      const protocol = errors.find((error) => error instanceof DownloadFailed);
      if (protocol) { await rm(transfer.side, { force: true }); throw protocol; }
      if (connections > 1 && errors.length && errors.every((error) => error instanceof HttpStatus && SERIAL_FALLBACK.has(error.status))) { connections = 1; continue; }
      const blocking = errors.find((error) => !isTransient(error));
      if (blocking) throw blocking;
      failures = covered(transfer.have) > before ? 0 : failures + 1;
      if (failures >= NETWORK_ATTEMPTS) throw new DownloadFailed('network', `could not reach ${new URL(transfer.source.url).host} after ${NETWORK_ATTEMPTS} tries`, { host: new URL(transfer.source.url).host, tries: NETWORK_ATTEMPTS });
      const hinted = errors.map((error) => (error instanceof HttpStatus ? error.retryAfterMs : 0));
      await wait(Math.min(RETRY_DELAY_MAX_MS, Math.max(RETRY_DELAY_BASE_MS * 2 ** failures, ...hinted)), run.signal);
    }
  } finally { await handle.close(); }
}

async function fetchWhole(transfer: Transfer, run: DownloadRun): Promise<void> {
  const handle = await open(transfer.part, 'w+');
  try {
    transfer.have = [];
    const answer = await request(transfer.source.url, {}, { signal: run.signal, connectWithinMs: connectWithin(run) });
    if (answer.status !== STATUS_OK) throw new HttpStatus(answer.status, retryAfter(answer));
    const record = (start: number, end: number) => { transfer.have = coalesce([...transfer.have, [start, end]]); transfer.report(transfer.have); };
    const reached = await pump(answer, { handle, record, signal: run.signal, connectWithinMs: connectWithin(run) }, 0, null);
    if (transfer.remote.total && reached !== transfer.remote.total) throw new TypeError(`the download stopped ${transfer.remote.total - reached} bytes early`);
  } finally { await handle.close(); }
}

export const HASH_CHUNK_BYTES = 4_194_304;
export async function sha256Of(path: string): Promise<string> {
  const hash = createHash('sha256');
  const handle = await open(path, 'r');
  const buffer = Buffer.allocUnsafe(HASH_CHUNK_BYTES);
  try {
    for (let at = 0; ;) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, at);
      if (!bytesRead) break;
      hash.update(buffer.subarray(0, bytesRead));
      at += bytesRead;
    }
  } finally { await handle.close(); }
  return hash.digest('hex');
}

async function publish(part: string, dest: string): Promise<void> {
  await mkdir(dirname(dest), { recursive: true });
  const deadline = Date.now() + RELEASE_WAIT_MS;
  for (;;) {
    try { await rename(part, dest); return; } catch (error) {
      const held = error instanceof Error && 'code' in error && (error.code === 'EPERM' || error.code === 'EBUSY');
      if (!held || Date.now() >= deadline) throw error;
      await Bun.sleep(RELEASE_STEP_MS);
    }
  }
}

async function finish(transfer: Transfer, run: DownloadRun): Promise<void> {
  run.onVerify?.();
  const actual = await sha256Of(transfer.part);
  if (actual !== transfer.source.sha256) {
    await rm(transfer.part, { force: true });
    await rm(transfer.side, { force: true });
    throw new DownloadFailed('hash', `${transfer.source.url} arrived damaged or changed: its sha256 is ${actual}, the pinned one is ${transfer.source.sha256}`, { url: transfer.source.url });
  }
  await publish(transfer.part, transfer.source.dest);
  await rm(transfer.side, { force: true });
}

const ready = async (source: Source) => (await stat(source.dest).then((s) => s.isFile()).catch(notThere)) && (await sha256Of(source.dest)) === source.sha256;

async function prepare(sources: Source[], run: DownloadRun): Promise<Transfer[]> {
  const transfers: Transfer[] = [];
  for (const source of sources) {
    if (!allowed(source.url)) throw new DownloadFailed('insecure', `refusing ${source.url}: only https downloads are allowed`, { url: source.url });
    if (await ready(source)) continue;
    const remote = await probe(source.url, { signal: run.signal, connectWithinMs: connectWithin(run) });
    const key = keyOf(source.url);
    const part = join(run.partials, `${key}.part`);
    const side = join(run.partials, `${key}.ranges`);
    const have = remote.ranged ? await loadSidecar(side, part, remote, source.sha256) : [];
    transfers.push({ source, remote, part, side, have, report: () => undefined });
  }
  return transfers;
}

export async function freeBytes(path: string): Promise<number> {
  const found = await statfs(path);
  return found.bavail * found.bsize;
}

async function ensureSpace(transfers: Transfer[], partials: string): Promise<void> {
  const needed = transfers.reduce((sum, t) => sum + Math.max(0, t.remote.total - covered(t.have)), 0);
  if (!needed) return;
  const free = await freeBytes(partials);
  if (needed + DISK_RESERVE_BYTES > free) throw new DownloadFailed('space', `the download needs ${needed + DISK_RESERVE_BYTES} bytes free and the disk has ${free}`, { needed: needed + DISK_RESERVE_BYTES, free });
}

function explained(error: unknown, url: string, signal: AbortSignal): Error {
  if (signal.aborted || error instanceof DownloadPaused) return new DownloadPaused('paused');
  if (error instanceof DownloadFailed) return error;
  const host = URL.parse(url)?.host ?? url;
  if (error instanceof HttpStatus && !TRANSIENT.has(error.status)) return new DownloadFailed('refused', `${host} refused the download (${error.status})`, { host, status: error.status });
  return new DownloadFailed('network', `could not reach ${host}: ${error instanceof Error ? error.message : String(error)}`, { host, tries: NETWORK_ATTEMPTS });
}

export async function download(sources: Source[], run: DownloadRun): Promise<void> {
  await mkdir(run.partials, { recursive: true });
  const transfers = await prepare(sources, run).catch((error: unknown) => { throw explained(error, sources[0]?.url ?? '', run.signal); });
  await ensureSpace(transfers, run.partials);
  const total = transfers.reduce((sum, t) => sum + t.remote.total, 0);
  const report = () => run.onProgress?.(transfers.reduce((sum, t) => sum + covered(t.have), 0), total);
  for (const transfer of transfers) transfer.report = report;
  report();
  for (const transfer of transfers) {
    try {
      if (transfer.remote.ranged && (transfer.remote.etag || transfer.source.sha256)) await fetchRanged(transfer, run); else await fetchWhole(transfer, run);
    } catch (error) {
      throw explained(error, transfer.source.url, run.signal);
    }
    if (run.signal.aborted) throw new DownloadPaused('paused');
    await finish(transfer, run);
  }
}

export async function dropPartials(sources: Source[], partials: string): Promise<void> {
  for (const source of sources) {
    const key = keyOf(source.url);
    await rm(join(partials, `${key}.part`), { force: true });
    await rm(join(partials, `${key}.ranges`), { force: true });
  }
}

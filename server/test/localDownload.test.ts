import { afterAll, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { coalesce, download, DownloadFailed, DownloadPaused, missing, split, type Source } from '../src/local/download.js';

const PAYLOAD_BYTES = 3_145_728;
const PAUSE_AFTER_BYTES = 1_048_576;
const CONNECTIONS = 4;
const STATUS_PARTIAL = 206;
const STATUS_OK = 200;
const STATUS_FORBIDDEN = 403;
const STATUS_REDIRECT = 302;
const HUGE_TOTAL = 1e18;
const RANGE = /^bytes=(\d+)-(\d+)$/;

const payload = new Uint8Array(PAYLOAD_BYTES).map((_, i) => (i * 7 + 3) % 251);
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const SHA = sha(payload);

type Reply = 'good' | 'whole-body' | 'wrong-bounds' | 'changed-size' | 'changed-etag' | 'short-body' | 'no-ranges' | 'refuse-parallel' | 'insecure-redirect' | 'huge';
interface Seen { active: number; most: number; served: number; requests: number }

function serve(reply: Reply) {
  const seen: Seen = { active: 0, most: 0, served: 0, requests: 0 };
  const server = Bun.serve({
    hostname: '127.0.0.1', port: 0,
    fetch(request) {
      seen.requests += 1;
      if (reply === 'insecure-redirect') return new Response(null, { status: STATUS_REDIRECT, headers: { location: 'http://example.com/model' } });
      const bounds = RANGE.exec(request.headers.get('range') ?? '');
      if (!bounds || reply === 'no-ranges') { seen.served += payload.length; return new Response(payload, { status: STATUS_OK, headers: { 'content-length': String(payload.length) } }); }
      const start = Number(bounds[1]);
      const end = Number(bounds[2]);
      const probe = start === 0 && end === 0;
      if (reply === 'refuse-parallel' && !probe && !(start === 0 && end === payload.length - 1) && end - start + 1 < payload.length) return new Response(null, { status: STATUS_FORBIDDEN });
      seen.active += 1;
      seen.most = Math.max(seen.most, seen.active);
      seen.active -= 1;
      const total = reply === 'huge' ? HUGE_TOTAL : reply === 'changed-size' && !probe ? payload.length + 1 : payload.length;
      let body = payload.subarray(start, end + 1);
      if (reply === 'short-body' && !probe) body = body.subarray(0, body.length - 1);
      if (reply === 'whole-body' && !probe) return new Response(payload, { status: STATUS_OK });
      const shown = reply === 'wrong-bounds' && !probe ? start + 1 : start;
      if (!probe) seen.served += body.length;
      return new Response(body, { status: STATUS_PARTIAL, headers: { 'content-range': `bytes ${shown}-${end}/${total}`, etag: reply === 'changed-etag' && !probe ? '"new"' : '"original"' } });
    },
  });
  return { server, seen, url: `http://127.0.0.1:${server.port}/model.gguf` };
}

const roots: string[] = [];
const place = () => { const root = mkdtempSync(join(tmpdir(), 'local-download-')); roots.push(root); return { root, partials: join(root, 'partials'), dest: join(root, 'models', 'model.gguf') }; };
afterAll(() => { for (const root of roots) rmSync(root, { recursive: true, force: true }); });

const run = (source: Source, partials: string, signal = new AbortController().signal, onProgress?: (done: number, total: number) => void) => download([source], { partials, signal, connections: CONNECTIONS, onProgress });

test('a ranged download arrives whole over parallel connections within the limit, checked and published', async () => {
  const { server, seen, url } = serve('good');
  const { partials, dest } = place();
  const reported: number[] = [];
  await run({ url, dest, sha256: SHA }, partials, undefined, (done) => reported.push(done));
  server.stop(true);
  expect(sha(new Uint8Array(readFileSync(dest)))).toBe(SHA);
  expect(seen.most).toBeLessThanOrEqual(CONNECTIONS);
  expect(reported.at(-1)).toBe(PAYLOAD_BYTES);
  expect(readdirSync(partials)).toEqual([]);
});

for (const reply of ['whole-body', 'wrong-bounds', 'changed-size', 'changed-etag', 'short-body'] as const) {
  test(`a server that answers a range wrongly (${reply}) never publishes a file`, async () => {
    const { server, url } = serve(reply);
    const { partials, dest } = place();
    const failed = await run({ url, dest, sha256: SHA }, partials).catch((error: unknown) => error);
    server.stop(true);
    expect(failed).toBeInstanceOf(DownloadFailed);
    expect(existsSync(dest)).toBe(false);
  });
}

test('bytes that do not match the pinned sha256 are thrown away', async () => {
  const { server, url } = serve('good');
  const { partials, dest } = place();
  const failed = await run({ url, dest, sha256: '0'.repeat(64) }, partials).catch((error: unknown) => error);
  server.stop(true);
  expect(failed).toBeInstanceOf(DownloadFailed);
  expect(failed instanceof DownloadFailed && failed.reason).toBe('hash');
  expect(existsSync(dest)).toBe(false);
  expect(readdirSync(partials)).toEqual([]);
});

test('a paused download keeps its bytes and the next run fetches only what is missing', async () => {
  const { server, seen, url } = serve('good');
  const { partials, dest } = place();
  const pause = new AbortController();
  const first = await run({ url, dest, sha256: SHA }, partials, pause.signal, (done) => { if (done >= PAUSE_AFTER_BYTES) pause.abort(); }).catch((error: unknown) => error);
  expect(first).toBeInstanceOf(DownloadPaused);
  expect(existsSync(dest)).toBe(false);
  const before = seen.served;
  await run({ url, dest, sha256: SHA }, partials);
  server.stop(true);
  expect(sha(new Uint8Array(readFileSync(dest)))).toBe(SHA);
  expect(seen.served - before).toBeLessThan(PAYLOAD_BYTES);
});

test('a server without byte ranges is read in one stream', async () => {
  const { server, url } = serve('no-ranges');
  const { partials, dest } = place();
  await run({ url, dest, sha256: SHA }, partials);
  server.stop(true);
  expect(sha(new Uint8Array(readFileSync(dest)))).toBe(SHA);
});

test('a host that refuses parallel ranges is read over one connection', async () => {
  const { server, url } = serve('refuse-parallel');
  const { partials, dest } = place();
  await run({ url, dest, sha256: SHA }, partials);
  server.stop(true);
  expect(sha(new Uint8Array(readFileSync(dest)))).toBe(SHA);
});

test('downloads go only over https, and a redirect cannot lead to plain http', async () => {
  const { partials, dest } = place();
  const plain = await run({ url: 'http://example.com/model.gguf', dest, sha256: SHA }, partials).catch((error: unknown) => error);
  expect(plain instanceof DownloadFailed && plain.reason).toBe('insecure');
  const { server, url } = serve('insecure-redirect');
  const redirected = await run({ url, dest, sha256: SHA }, partials).catch((error: unknown) => error);
  server.stop(true);
  expect(redirected instanceof DownloadFailed && redirected.reason).toBe('insecure');
});

test('a file already in place with the pinned sha256 is not downloaded again', async () => {
  const { server, seen, url } = serve('good');
  const { root, partials, dest } = place();
  await run({ url, dest, sha256: SHA }, partials);
  const requests = seen.requests;
  await run({ url, dest, sha256: SHA }, partials);
  server.stop(true);
  expect(seen.requests).toBe(requests);
  expect(existsSync(root)).toBe(true);
});

test('a download larger than the free disk space does not start', async () => {
  const { server, url } = serve('huge');
  const { partials, dest } = place();
  const failed = await run({ url, dest, sha256: SHA }, partials).catch((error: unknown) => error);
  server.stop(true);
  expect(failed instanceof DownloadFailed && failed.reason).toBe('space');
});

test('a resume ignores a progress record written for another file', async () => {
  const { server, url } = serve('good');
  const { partials, dest } = place();
  const key = createHash('sha256').update(url).digest('hex');
  await Bun.write(join(partials, `${key}.part`), new Uint8Array(PAYLOAD_BYTES));
  writeFileSync(join(partials, `${key}.ranges`), JSON.stringify({ total: PAYLOAD_BYTES, etag: '"other"', sha256: SHA, ranges: [[0, PAYLOAD_BYTES]] }));
  await run({ url, dest, sha256: SHA }, partials);
  server.stop(true);
  expect(sha(new Uint8Array(readFileSync(dest)))).toBe(SHA);
});

test('ranges merge, gaps are what is left, and work splits across connections', () => {
  expect(coalesce([[5, 9], [0, 3], [3, 5]])).toEqual([[0, 9]]);
  expect(missing(10, [[2, 4], [6, 8]])).toEqual([[0, 2], [4, 6], [8, 10]]);
  expect(split([[0, 10]], 3).map(([a, b]) => b - a).reduce((x, y) => x + y)).toBe(10);
});

const HASH_ROUNDS = 1000;
const HASH_FILE_BYTES = 16_777_216;
const ROUND_DEADLINE_MS = 2_000;
const MANY_HASHES_MS = 120_000;
test('hashing finishes every time: a thousand rounds over the same file, none stalls', async () => {
  const { sha256Of } = await import('../src/local/download.js');
  const folder = mkdtempSync(join(tmpdir(), 'dd-hash-'));
  const path = join(folder, 'random.bin');
  const bytes = Buffer.alloc(HASH_FILE_BYTES);
  for (let at = 0; at < bytes.length; at += 4) bytes.writeUInt32LE((at * 2_654_435_761) >>> 0, at);
  writeFileSync(path, bytes);
  const expected = createHash('sha256').update(bytes).digest('hex');
  const stalled = (): Promise<string> => Bun.sleep(ROUND_DEADLINE_MS).then(() => 'stalled');
  try {
    for (let round = 0; round < HASH_ROUNDS; round++) expect(await Promise.race([sha256Of(path), stalled()])).toBe(expected);
  } finally { rmSync(folder, { recursive: true, force: true }); }
}, MANY_HASHES_MS);

const CONNECT_WITHIN_MS = 300;
const SLOW_PIECES = 6;
const PIECE_EVERY_MS = 150;

function serveSlowly(ranged: boolean) {
  const server = Bun.serve({
    hostname: '127.0.0.1', port: 0,
    fetch(request) {
      const bounds = RANGE.exec(request.headers.get('range') ?? '');
      const start = ranged && bounds ? Number(bounds[1]) : 0;
      const end = ranged && bounds ? Number(bounds[2]) + 1 : payload.length;
      const body = payload.subarray(start, end);
      const headers: Record<string, string> = ranged && bounds ? { 'content-range': `bytes ${start}-${end - 1}/${payload.length}`, etag: '"slow"' } : { 'content-length': String(payload.length) };
      const status = ranged && bounds ? STATUS_PARTIAL : STATUS_OK;
      if (end - start <= 1) return new Response(body, { status, headers });
      const piece = Math.ceil(body.length / SLOW_PIECES);
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          for (let at = 0; at < body.length; at += piece) { await Bun.sleep(PIECE_EVERY_MS); controller.enqueue(body.slice(at, at + piece)); }
          controller.close();
        },
      });
      return new Response(stream, { status, headers });
    },
  });
  return { server, url: `http://127.0.0.1:${server.port}/model.gguf` };
}

for (const ranged of [true, false]) {
  test(`a body that takes longer than the wait for an answer still arrives (${ranged ? 'byte ranges' : 'one stream'})`, async () => {
    const { server, url } = serveSlowly(ranged);
    const { partials, dest } = place();
    await download([{ url, dest, sha256: SHA }], { partials, signal: new AbortController().signal, connections: 1, connectWithinMs: CONNECT_WITHIN_MS });
    server.stop(true);
    expect(sha(new Uint8Array(readFileSync(dest)))).toBe(SHA);
  });
}

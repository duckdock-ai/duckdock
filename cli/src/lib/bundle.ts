import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { CURRENT } from '../../../server/src/admin/startAtLogin.js';
import { Expected } from './output.js';

export const BUNDLE = 'DuckDock-source.tar.gz';
const SUMS = 'SHA256SUMS';
const RELEASES = 'https://github.com/duckdock-ai/duckdock/releases';
const VERSIONS = 'versions';
const KEEP_VERSIONS = 2;
const REDIRECTED = 300;
const TAG_IN_URL = /\/tag\/([^/?#]+)$/;
const DOWNLOAD_WAIT_MS = 300_000;
const manifest = z.object({ version: z.string() });
const tar = () => (process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar');

const releases = () => process.env.DUCKDOCK_RELEASES ?? RELEASES;
const pinned = () => process.env.DUCKDOCK_DOWNLOAD_URL ?? null;

export async function newestRelease(): Promise<string | null> {
  if (pinned()) return null;
  const answer = await fetch(`${releases()}/latest`, { redirect: 'manual', signal: AbortSignal.timeout(DOWNLOAD_WAIT_MS) }).catch(() => null);
  if (!answer || answer.status < REDIRECTED) return null;
  return answer.headers.get('location')?.match(TAG_IN_URL)?.[1] ?? null;
}

async function download(url: string): Promise<Buffer> {
  const answer = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_WAIT_MS) }).catch(() => null);
  if (!answer?.ok) throw new Expected(`Could not download ${url}${answer ? ` (HTTP ${answer.status})` : ''}.`);
  return Buffer.from(await answer.arrayBuffer());
}

export function checksumOf(sums: string, name: string): string | null {
  for (const line of sums.split('\n')) {
    const [sum, file] = line.trim().split(/\s+/);
    if (sum && file?.replace(/^\*/, '') === name) return sum.toLowerCase();
  }
  return null;
}

export async function fetchVerified(tag: string | null): Promise<Buffer> {
  const from = pinned() ?? `${releases()}/download/${tag ?? ''}`;
  const sums = (await download(`${from}/${SUMS}`)).toString('utf8');
  const expected = checksumOf(sums, BUNDLE);
  if (!expected) throw new Expected(`The release lists no checksum for ${BUNDLE}.`);
  const bundle = await download(`${from}/${BUNDLE}`);
  if (createHash('sha256').update(bundle).digest('hex') !== expected) throw new Expected('The download does not match the checksum the release published; nothing was changed.');
  return bundle;
}

export function unpack(installRoot: string, bundle: Buffer): { version: string; folder: string } {
  const work = mkdtempSync(join(tmpdir(), 'duckdock-update-'));
  const incoming = join(installRoot, VERSIONS, `.incoming-${process.pid}`);
  try {
    writeFileSync(join(work, BUNDLE), bundle);
    rmSync(incoming, { recursive: true, force: true });
    mkdirSync(incoming, { recursive: true });
    execFileSync(tar(), ['-xzf', join(work, BUNDLE), '-C', incoming], { stdio: ['ignore', 'ignore', 'pipe'] });
    const { version } = manifest.parse(JSON.parse(readFileSync(join(incoming, 'package.json'), 'utf8')));
    const folder = join(installRoot, VERSIONS, version);
    rmSync(folder, { recursive: true, force: true });
    renameSync(incoming, folder);
    return { version, folder };
  } finally {
    rmSync(work, { recursive: true, force: true });
    rmSync(incoming, { recursive: true, force: true });
  }
}

export function pointCurrent(installRoot: string, version: string) {
  const current = join(installRoot, CURRENT);
  const windows = process.platform === 'win32';
  if (lstatSync(current, { throwIfNoEntry: false })) (windows ? rmdirSync : unlinkSync)(current);
  if (windows) symlinkSync(join(installRoot, VERSIONS, version), current, 'junction');
  else symlinkSync(join(VERSIONS, version), current);
}

export function pruneVersions(installRoot: string, keep: string) {
  const folder = join(installRoot, VERSIONS);
  const old = readdirSync(folder).filter((name) => !name.startsWith('.') && name !== keep)
    .sort((a, b) => statSync(join(folder, b)).mtimeMs - statSync(join(folder, a)).mtimeMs).slice(KEEP_VERSIONS - 1);
  for (const name of old) rmSync(join(folder, name), { recursive: true, force: true });
}

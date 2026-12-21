import { execFile } from 'node:child_process';
import { lstat, mkdir, readdir, readFile, readlink, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { gunzipSync } from 'node:zlib';

export const UNPACK_TIMEOUT_MS = 300_000;
const TAR_OUTPUT_BYTES = 16_777_216;
const AR_MAGIC = '!<arch>\n';
const AR_HEADER_BYTES = 60;
const AR_NAME_BYTES = 16;
const AR_SIZE_START = 48;
const AR_SIZE_END = 58;
const DATA_MEMBER = /^data\.tar(\.(gz|xz|zst))?\/?$/;

export class UnpackFailed extends Error {}

function tar(args: string[]): Promise<void> {
  return new Promise((done, fail) => execFile('tar', args, { timeout: UNPACK_TIMEOUT_MS, windowsHide: true, maxBuffer: TAR_OUTPUT_BYTES }, (error, _out, err) => (error ? fail(new UnpackFailed(`tar ${args[0]} failed: ${err || error.message}`)) : done())));
}

const inside = (root: string, path: string) => { const step = relative(root, path); return step === '' || (!step.startsWith('..') && !isAbsolute(step)); };

export async function checkContained(root: string): Promise<void> {
  const base = await realpath(root);
  const walk = async (folder: string): Promise<void> => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isSymbolicLink()) {
        const target = await readlink(path);
        if (isAbsolute(target) || !inside(base, resolve(dirname(path), target))) throw new UnpackFailed(`the archive holds a link that points outside it: ${relative(base, path)}`);
      } else if (entry.isDirectory()) await walk(path);
    }
  };
  await walk(base);
}

export async function unpackArchive(archive: string, into: string): Promise<void> {
  await rm(into, { recursive: true, force: true });
  await mkdir(into, { recursive: true });
  await tar(['-xf', archive, '-C', into]);
  await checkContained(into);
}

export function arMembers(bytes: Uint8Array): { name: string; data: Uint8Array }[] {
  const text = (from: number, to: number) => new TextDecoder().decode(bytes.subarray(from, to));
  if (text(0, AR_MAGIC.length) !== AR_MAGIC) throw new UnpackFailed('not a Debian package');
  const members: { name: string; data: Uint8Array }[] = [];
  for (let at = AR_MAGIC.length; at + AR_HEADER_BYTES <= bytes.length;) {
    const name = text(at, at + AR_NAME_BYTES).trim();
    const size = Number(text(at + AR_SIZE_START, at + AR_SIZE_END).trim());
    if (!Number.isInteger(size) || size < 0) throw new UnpackFailed('a Debian package member has no size');
    const start = at + AR_HEADER_BYTES;
    members.push({ name, data: bytes.subarray(start, start + size) });
    at = start + size + (size % 2);
  }
  return members;
}

function decompressed(name: string, data: Uint8Array): Uint8Array {
  if (name.endsWith('.zst/') || name.endsWith('.zst')) return Bun.zstdDecompressSync(data);
  if (name.endsWith('.gz/') || name.endsWith('.gz')) return gunzipSync(data);
  return data;
}

export async function unpackDeb(deb: string, into: string): Promise<void> {
  const member = arMembers(new Uint8Array(await readFile(deb))).find((one) => DATA_MEMBER.test(one.name));
  if (!member) throw new UnpackFailed('the Debian package holds no data archive');
  const xz = member.name.includes('.xz');
  const payload = join(dirname(into), `${member.name.replaceAll('/', '')}`);
  await writeFile(payload, xz ? member.data : decompressed(member.name, member.data));
  await rm(into, { recursive: true, force: true });
  await mkdir(into, { recursive: true });
  try { await tar([xz ? '-xJf' : '-xf', payload, '-C', into]); } finally { await rm(payload, { force: true }); }
  await checkContained(into);
}

export async function findFile(root: string, name: string): Promise<string | null> {
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isFile() && entry.name === name) return path;
    if (entry.isDirectory()) { const found = await findFile(path, name); if (found) return found; }
  }
  return null;
}

export async function filesUnder(root: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) out.push(...(await filesUnder(path)));
    else if ((await lstat(path)).isFile() || entry.isSymbolicLink()) out.push(path);
  }
  return out;
}

export const relativeParts = (root: string, path: string): string[] => relative(root, path).split(sep);

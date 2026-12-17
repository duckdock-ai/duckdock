import { inflateRawSync } from 'node:zlib';

const END_SIGNATURE = 0x06054b50;
const ENTRY_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const END_SIZE = 22;
const MAX_COMMENT = 0xffff;
const ENTRY_SIZE = 46;
const LOCAL_SIZE = 30;
const STORED = 0;
const DEFLATED = 8;
const ZIP64_MARK = 0xffffffff;
const MAX_ENTRY_BYTES = 104_857_600;
const AT_END = { count: 10, directory: 16 };
const AT_ENTRY = { method: 10, packed: 20, size: 24, name: 28, extra: 30, comment: 32, local: 42 };
const AT_LOCAL = { name: 26, extra: 28 };

export type Zip = Map<string, () => Uint8Array>;

function endOf(view: DataView): number {
  const lowest = Math.max(0, view.byteLength - END_SIZE - MAX_COMMENT);
  for (let at = view.byteLength - END_SIZE; at >= lowest; at--) if (view.getUint32(at, true) === END_SIGNATURE) return at;
  throw new Error('not a zip archive');
}

function contentOf(bytes: Uint8Array, view: DataView, entry: { local: number; method: number; packed: number; size: number }): Uint8Array {
  if (view.getUint32(entry.local, true) !== LOCAL_SIGNATURE) throw new Error('a broken zip archive');
  const start = entry.local + LOCAL_SIZE + view.getUint16(entry.local + AT_LOCAL.name, true) + view.getUint16(entry.local + AT_LOCAL.extra, true);
  const packed = bytes.subarray(start, start + entry.packed);
  if (entry.method === STORED) return packed;
  if (entry.method !== DEFLATED) throw new Error(`a zip entry packed with method ${entry.method}`);
  if (entry.size > MAX_ENTRY_BYTES) throw new Error('a zip entry over the size limit');
  return new Uint8Array(inflateRawSync(packed, { maxOutputLength: MAX_ENTRY_BYTES }));
}

export function readZip(bytes: Uint8Array): Zip {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = endOf(view);
  const count = view.getUint16(end + AT_END.count, true);
  let at = view.getUint32(end + AT_END.directory, true);
  if (at === ZIP64_MARK) throw new Error('a zip64 archive');
  const zip: Zip = new Map();
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== ENTRY_SIGNATURE) throw new Error('a broken zip archive');
    const nameLength = view.getUint16(at + AT_ENTRY.name, true);
    const name = new TextDecoder().decode(bytes.subarray(at + ENTRY_SIZE, at + ENTRY_SIZE + nameLength));
    const entry = { method: view.getUint16(at + AT_ENTRY.method, true), packed: view.getUint32(at + AT_ENTRY.packed, true), size: view.getUint32(at + AT_ENTRY.size, true), local: view.getUint32(at + AT_ENTRY.local, true) };
    zip.set(name, () => contentOf(bytes, view, entry));
    at += ENTRY_SIZE + nameLength + view.getUint16(at + AT_ENTRY.extra, true) + view.getUint16(at + AT_ENTRY.comment, true);
  }
  return zip;
}

export const zipText = (zip: Zip, name: string): string => { const read = zip.get(name); return read ? new TextDecoder().decode(read()) : ''; };

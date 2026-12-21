import { git } from '../platform/git.js';
import { gitBytes } from '../platform/gitRun.js';

const MAX_TEXT_BYTES = 4_194_304;
const TREE_ENTRY = /^(\d+) (\w+) ([0-9a-f]+)\t([\s\S]+)$/;
const BLOB = 'blob';
const NEWLINE = 10;

export interface BaseTree { commit: string; blobs: Map<string, string> }

export async function baseCommit(root: string, branch: string): Promise<string> {
  return (await git(root, 'rev-parse', '--verify', `${branch}^{commit}`)).trim();
}

export async function baseTree(root: string, branch: string): Promise<BaseTree> {
  const commit = await baseCommit(root, branch);
  const listed = await git(root, 'ls-tree', '-r', '-z', '--full-tree', commit);
  const blobs = new Map<string, string>();
  for (const entry of listed.split('\0')) {
    const found = TREE_ENTRY.exec(entry);
    if (found?.[2] === BLOB && found[3] && found[4]) blobs.set(found[4], found[3]);
  }
  return { commit, blobs };
}

function headerEnd(bytes: Uint8Array, from: number): number {
  const end = bytes.indexOf(NEWLINE, from);
  return end < 0 ? bytes.length : end;
}

export async function blobTexts(root: string, shas: string[]): Promise<Map<string, string>> {
  const texts = new Map<string, string>();
  const wanted = [...new Set(shas)];
  if (!wanted.length) return texts;
  const bytes = await gitBytes(root, ['cat-file', '--batch'], `${wanted.join('\n')}\n`);
  const decoder = new TextDecoder();
  let at = 0;
  while (at < bytes.length) {
    const end = headerEnd(bytes, at);
    const [sha = '', type = '', size = ''] = decoder.decode(bytes.subarray(at, end)).split(' ');
    const length = Number(size) || 0;
    if (type === BLOB && length <= MAX_TEXT_BYTES) texts.set(sha, decoder.decode(bytes.subarray(end + 1, end + 1 + length)));
    at = end + 1 + (type === BLOB ? length + 1 : 0);
  }
  return texts;
}

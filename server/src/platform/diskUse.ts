import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

const UNCOUNTED = new Set(['ENOENT', 'EACCES', 'EPERM']);
const uncounted = <T>(none: T) => (error: unknown): T => {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string' && UNCOUNTED.has(error.code)) return none;
  throw error;
};

export async function bytesOf(path: string): Promise<number> {
  const info = await lstat(path).catch(uncounted(null));
  if (!info) return 0;
  if (!info.isDirectory()) return info.size;
  const inside = await readdir(path).catch(uncounted<string[]>([]));
  return (await Promise.all(inside.map((name) => bytesOf(join(path, name))))).reduce((sum, size) => sum + size, 0);
}

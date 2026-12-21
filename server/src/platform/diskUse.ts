import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

export async function bytesOf(path: string): Promise<number> {
  const info = await lstat(path).catch(() => null);
  if (!info) return 0;
  if (!info.isDirectory()) return info.size;
  const inside = await readdir(path).catch(() => []);
  return (await Promise.all(inside.map((name) => bytesOf(join(path, name))))).reduce((sum, size) => sum + size, 0);
}

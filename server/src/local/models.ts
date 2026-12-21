import { rm, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { CatalogEntry } from './catalog.js';
import type { Source } from './download.js';
import { modelsDir } from './localHome.js';

const HUB = 'https://huggingface.co';
const sizeOf = (path: string): Promise<number> => stat(path).then((found) => (found.isFile() ? found.size : -1), () => -1);

export const modelPath = (file: CatalogEntry['files'][number]): string => join(modelsDir(), basename(file.path));

export const modelSources = (entry: CatalogEntry): Source[] =>
  entry.files.map((file) => ({ url: `${HUB}/${entry.repo}/resolve/${entry.revision}/${file.path}`, sha256: file.sha256, dest: modelPath(file) }));

export async function isDownloaded(entry: CatalogEntry): Promise<boolean> {
  const sizes = await Promise.all(entry.files.map((file) => sizeOf(modelPath(file))));
  return sizes.every((size, index) => size === entry.files[index]?.size_bytes);
}

export async function deleteModel(entry: CatalogEntry): Promise<void> {
  for (const file of entry.files) await rm(modelPath(file), { force: true });
}

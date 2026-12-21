import { MAX_CONTEXT_FILES, SKIPPED_FOLDERS } from '../../../server/src/projects/contextFiles.shared';
import { desktopPathOf } from '../platform/desktop';
import type { Picked } from './projectStart';

export type Dropped = { kind: 'folder'; path: string } | { kind: 'files'; files: Picked[] } | { kind: 'none' };

const readAll = (reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> => new Promise((resolve, reject) => {
  const all: FileSystemEntry[] = [];
  const next = () => reader.readEntries((batch) => { if (!batch.length) { resolve(all); return; } all.push(...batch); next(); }, reject);
  next();
});

const fileOf = (entry: FileSystemFileEntry) => new Promise<File>((resolve, reject) => entry.file(resolve, reject));

async function filesOf(entry: FileSystemEntry, at: string): Promise<Picked[]> {
  const path = at ? `${at}/${entry.name}` : entry.name;
  if (entry.name.startsWith('.') || SKIPPED_FOLDERS.includes(entry.name)) return [];
  if (entry instanceof FileSystemFileEntry) return [{ path, file: await fileOf(entry) }];
  if (!(entry instanceof FileSystemDirectoryEntry)) return [];
  const inside = await readAll(entry.createReader());
  return (await Promise.all(inside.map((one) => filesOf(one, path)))).flat();
}

export async function droppedOf(data: DataTransfer): Promise<Dropped> {
  const entries = [...data.items].filter((item) => item.kind === 'file').map((item) => item.webkitGetAsEntry());
  const [first] = [...data.files];
  const path = entries.length === 1 && entries[0]?.isDirectory && first ? desktopPathOf(first) : null;
  if (path) return { kind: 'folder', path };
  const files = (await Promise.all(entries.map((entry) => (entry ? filesOf(entry, '') : [])))).flat();
  return files.length ? { kind: 'files', files } : { kind: 'none' };
}

export const pickedOf = (list: FileList | null): Picked[] => [...(list ?? [])].filter((file) => !file.name.startsWith('.')).map((file) => ({ path: file.webkitRelativePath || file.name, file }));
export const tooMany = (files: Picked[]) => files.length > MAX_CONTEXT_FILES;

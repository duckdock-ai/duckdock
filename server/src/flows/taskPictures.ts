import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Task } from '../db.js';
import type { Picture } from '../agents/adapters/types.js';
import { fitPicture } from '../knowledge/pictureFit.js';
import { m } from '../platform/i18n.js';
import { taskFilesIn } from '../fields/taskFiles.js';

export const MAX_SHOWN_PICTURES = 8;
const FOLDER = 'task-files';

export interface GivenFiles { images: Picture[]; note: string; reads: string[] }
const NO_FILES: GivenFiles = { images: [], note: '', reads: [] };

export interface FilesAsked { fresh: boolean; edge: number; temp: string; here: boolean; inline: boolean }
type Found = ReturnType<typeof taskFilesIn>;
const encoded = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

function givenHere({ pictures, files }: Found, edge: number, temp: string): GivenFiles {
  const folder = join(temp, FOLDER);
  mkdirSync(folder, { recursive: true });
  const copied = (from: string, name: string) => { const to = join(folder, name); copyFileSync(from, to); return to; };
  const images: Picture[] = [];
  const lines: string[] = [];
  for (const picture of pictures) {
    const path = copied(picture.path, picture.name);
    const fit = images.length < MAX_SHOWN_PICTURES ? fitPicture(picture.type, readFileSync(path), edge) : null;
    if (fit) images.push({ type: fit.type, data: encoded(fit.bytes), path });
    lines.push(fit ? m().taskPictureShown(lines.length + 1, images.length, path) : m().taskPictureByPath(lines.length + 1, path));
  }
  for (const file of files) lines.push(m().taskFileByPath(lines.length + 1, file.name, copied(file.path, `${basename(file.path)}-${basename(file.name)}`)));
  return { images, note: m().taskFilesGiven(lines.join('\n')), reads: [folder] };
}

function givenAway({ pictures, files }: Found, edge: number, inline: boolean): GivenFiles {
  const images: Picture[] = [];
  const lines: string[] = [];
  for (const picture of pictures) {
    const fit = inline && images.length < MAX_SHOWN_PICTURES ? fitPicture(picture.type, readFileSync(picture.path), edge) : null;
    if (fit) images.push({ type: fit.type, data: encoded(fit.bytes) });
    lines.push(fit ? m().taskPictureShownAway(lines.length + 1, images.length) : m().taskPictureAway(lines.length + 1));
  }
  for (const file of files) lines.push(m().taskFileAway(lines.length + 1, file.name));
  return { images, note: m().taskFilesAway(lines.join('\n')), reads: [] };
}

export function givenFiles(task: Pick<Task, 'project_id' | 'description'>, asked: FilesAsked): GivenFiles {
  if (!asked.fresh) return NO_FILES;
  const found = taskFilesIn(task.project_id, task.description);
  if (!found.pictures.length && !found.files.length) return NO_FILES;
  return asked.here ? givenHere(found, asked.edge, asked.temp) : givenAway(found, asked.edge, asked.inline);
}

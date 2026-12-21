import { pictureFilesIn, type PictureFile } from '../platform/files.js';
import { filePath, storedFile } from './inputFiles.js';

export const projectFileRoute = (projectId: string, id: string) => `/api/projects/${projectId}/files/${id}`;
const projectFilePattern = (projectId: string) => new RegExp(`/api/projects/${projectId}/files/([a-z0-9]+)`, 'gi');

export interface TaskFile { name: string; path: string }
export interface TaskFiles { pictures: PictureFile[]; files: TaskFile[] }
export function taskFilesIn(projectId: string, description: string): TaskFiles {
  const ids = [...new Set([...description.matchAll(projectFilePattern(projectId))].flatMap((found) => (found[1] ? [found[1]] : [])))];
  const files = ids.flatMap((id) => { const file = storedFile(projectId, id); return file ? [{ name: file.name, path: filePath(projectId, file.id) }] : []; });
  return { pictures: pictureFilesIn(description), files };
}

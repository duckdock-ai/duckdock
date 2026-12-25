export const PICTURE_TYPES: Readonly<Record<string, string>> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' };
export const PICTURE_HOW = ['made', 'read'] as const;
export type PictureHow = (typeof PICTURE_HOW)[number];
export interface OutputPicture { path: string; src: string; how: PictureHow; at: number }

export const nameOfPath = (path: string): string => path.split('/').filter(Boolean).at(-1) ?? path;
export const extensionOf = (path: string): string => { const name = nameOfPath(path); const dot = name.lastIndexOf('.'); return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''; };
export const pictureTypeOf = (path: string): string => PICTURE_TYPES[extensionOf(path)] ?? '';
export const isPicturePath = (path: string): boolean => pictureTypeOf(path) !== '';
export const copyFileSrc = (taskId: string, path: string, at = 0): string => `/api/tasks/${encodeURIComponent(taskId)}/files/${path.split('/').filter(Boolean).map(encodeURIComponent).join('/')}${at ? `?v=${Math.round(at)}` : ''}`;

export const artifactSrc = (taskId: string, name: string): string => `/api/tasks/${encodeURIComponent(taskId)}/artifacts/${encodeURIComponent(name)}`;

const OWN_PICTURE = /^\/api\/(?:files\/[\w-]+\.(?:png|jpg|webp|gif)|chat-images\/[\w-]+\.(?:png|jpg|webp|gif)|tasks\/[^/?#]+\/files\/[^?#]+(?:\?v=\d+)?|tasks\/[^/?#]+\/artifacts\/[^/?#]+)$/;
export const isOwnPictureSrc = (src: string): boolean => OWN_PICTURE.test(src) && !src.split('/').includes('..');

export interface ViewedFile { src: string; path: string }
export interface CallShown { tool?: string; input?: Record<string, unknown> | null; ok?: boolean; images?: string[] }

const COPY_FILE = /^\/api\/tasks\/[^/]+\/files\/([^?#]+)/;
const NOT_RELATIVE = /^(?:[a-z][a-z0-9+.-]*:|\/|#|\\)/i;
const ABSOLUTE = /^(?:[\\/]|[A-Za-z]:)/;
const WRITING_TOOLS = new Set(['Write', 'Edit', 'MultiEdit']);

function pathOfSrc(src: string, alt: string): string {
  const inCopy = COPY_FILE.exec(src)?.[1];
  if (!inCopy) return alt || src;
  try { return decodeURIComponent(inCopy); } catch { return inCopy; }
}

export function pictureOfSrc(src: string, alt: string, copy: string): ViewedFile | null {
  if (isOwnPictureSrc(src)) return { src, path: pathOfSrc(src, alt) };
  const path = src.replace(/^\.\//, '');
  if (!copy || NOT_RELATIVE.test(path) || !isPicturePath(path) || path.split('/').includes('..')) return null;
  return { src: copyFileSrc(copy, path), path };
}

const fieldOf = (input: Record<string, unknown> | null | undefined, key: string): string => { const value = input?.[key]; return typeof value === 'string' ? value : ''; };

export function picturesOfCall(detail: CallShown | null, line: string, taskId: string, at: number): ViewedFile[] {
  if (!detail) return [];
  const path = fieldOf(detail.input, 'file_path');
  const read = (detail.images ?? []).map((src) => ({ src, path: path || detail.tool || line }));
  const wrote = detail.ok === true && WRITING_TOOLS.has(detail.tool ?? '') && isPicturePath(path) && !ABSOLUTE.test(path) && !path.split('/').includes('..');
  return wrote ? [...read, { src: copyFileSrc(taskId, path, at), path }] : read;
}

import { lstatSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

const GIT_FOLDER = '.git';
const NTFS_SHORT_GIT = 'git~1';
const PARENT = '..';
const SEPARATORS = /[\\/]+/;
const HFS_IGNORED = /[‌-‏‪-‮⁪-⁯﻿]/g;
const NTFS_STREAM = /:.*$/;
const NTFS_TAIL = /[. ]+$/;

export const pathParts = (path: string): string[] => path.split(SEPARATORS).filter((part) => part !== '' && part !== '.');

export function isGitFolderName(part: string): boolean {
  const plain = part.replace(HFS_IGNORED, '').replace(NTFS_STREAM, '').replace(NTFS_TAIL, '').toLowerCase();
  return plain === GIT_FOLDER || plain === NTFS_SHORT_GIT;
}

export const touchesGitFolder = (path: string): boolean => pathParts(path).some(isGitFolderName);

export const staysInside = (path: string): boolean => {
  const parts = pathParts(path);
  return parts.length > 0 && !parts.some((part) => part === PARENT || isGitFolderName(part));
};

export const isOneName = (name: string): boolean => staysInside(name) && pathParts(name).join('/') === name && pathParts(name).length === 1;

const isLink =(path: string) => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;

export function placeInside(folder: string, path: string): string | null {
  if (!staysInside(path)) return null;
  const base = resolve(folder);
  let at = base;
  for (const part of pathParts(path)) {
    at = join(at, part);
    if (isLink(at)) return null;
  }
  return at.startsWith(base + sep) ? at : null;
}

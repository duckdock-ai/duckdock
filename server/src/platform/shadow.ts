import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DUCKDOCK_HOME } from './home.js';

const NAME_CHARS = 16;
export const SHADOWS = join(DUCKDOCK_HOME, 'shadows');
export const shadowOf = (folder: string) => join(SHADOWS, createHash('sha256').update(resolve(folder)).digest('hex').slice(0, NAME_CHARS));
export const isShadowed = (folder: string) => existsSync(join(shadowOf(folder), 'HEAD'));
export const gitDirOf = (repo: string) => (isShadowed(repo) ? shadowOf(repo) : join(repo, '.git'));
export const gitEnv = (cwd: string): NodeJS.ProcessEnv => (isShadowed(cwd) ? { ...process.env, GIT_DIR: shadowOf(cwd), GIT_WORK_TREE: resolve(cwd) } : process.env);

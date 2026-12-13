import { app } from 'electron';
import { join } from 'node:path';
import { z } from 'zod';
import { feedOf, type UpdateFeed } from './feed.js';

export const PROTOCOL = 'duckdock';
export const DATA_FOLDER = 'data';
export const LOOPBACK = '127.0.0.1';

const Overrides = z.object({
  DUCKDOCK_HOME: z.string().min(1).optional(),
  DUCKDOCK_UPDATE_URL: z.url().optional(),
  DUCKDOCK_DESKTOP_BUN: z.string().min(1).optional(),
  DUCKDOCK_DESKTOP_ENTRY: z.string().min(1).optional(),
  DUCKDOCK_DESKTOP_WEB_DIST: z.string().min(1).optional(),
});
const overrides = Overrides.parse(process.env);

export interface ServerLaunch { command: string; args: string[]; cwd: string; env: Record<string, string> }

const EXECUTABLE = process.platform === 'win32' ? 'duckdock-server.exe' : 'duckdock-server';

function developmentLaunch(): ServerLaunch {
  const { DUCKDOCK_DESKTOP_BUN: bun, DUCKDOCK_DESKTOP_ENTRY: entry, DUCKDOCK_DESKTOP_WEB_DIST: webDist } = overrides;
  if (!bun || !entry || !webDist) throw new Error('Start the unpackaged app with bun run desktop:dev: it names the server entry, bun and the built interface.');
  return { command: bun, args: [entry], cwd: app.getAppPath(), env: { DUCKDOCK_WEB_DIST: webDist } };
}

export function serverLaunch(): ServerLaunch {
  if (!app.isPackaged) return developmentLaunch();
  const server = join(process.resourcesPath, 'server');
  return { command: join(server, EXECUTABLE), args: [], cwd: server, env: { DUCKDOCK_WEB_DIST: join(process.resourcesPath, 'web'), DUCKDOCK_SERVER_FILES: server } };
}

export const dataFolder = (): string => overrides.DUCKDOCK_HOME ?? join(app.getPath('userData'), DATA_FOLDER);
export const updateFeed = (): UpdateFeed => feedOf(overrides.DUCKDOCK_UPDATE_URL);

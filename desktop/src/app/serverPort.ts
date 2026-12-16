import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

export const LOOPBACK = '127.0.0.1';
export const PORT_FILE = 'desktop-port.json';
export const LISTENING_FILE = 'listening.json';
export const PORT_TAKEN_EXIT = 75;
export const NEWER_DATA_EXIT = 76;
export const ANY_PORT = 0;
const MAX_PORT = 65_535;

const StoredPort = z.object({ port: z.number().int().min(1).max(MAX_PORT) });
const Listening = z.object({ port: z.number().int().min(1).max(MAX_PORT), pid: z.number().int().positive() });

function readShaped<T>(file: string, shape: z.ZodType<T>): T | null {
  try {
    const parsed = shape.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    return parsed.success ? parsed.data : null;
  } catch { return null; }
}

export const keptPort = (home: string): number => readShaped(join(home, PORT_FILE), StoredPort)?.port ?? ANY_PORT;

const OWNER_ONLY_FOLDER = 0o700;

export const makeDataFolder = (home: string): void => { mkdirSync(home, { recursive: true, mode: OWNER_ONLY_FOLDER }); };

export function keepPort(home: string, port: number): void {
  makeDataFolder(home);
  writeFileSync(join(home, PORT_FILE), JSON.stringify({ port }));
}

export function listeningOn(home: string, pid: number): number | null {
  const said = readShaped(join(home, LISTENING_FILE), Listening);
  return said?.pid === pid ? said.port : null;
}

import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { readJson } from './stored.js';

export const LISTENING_FILE = 'listening.json';
export const PORT_TAKEN_EXIT = 75;
const Listening = z.object({ port: z.number().int().positive(), pid: z.number().int().positive() });

export function listeningIn(home: string, pid: number): number | null {
  let text: string;
  try { text = readFileSync(join(home, LISTENING_FILE), 'utf8'); } catch { return null; }
  const said = readJson(text, Listening);
  return said?.pid === pid ? said.port : null;
}

export const noteListening = (home: string, port: number): void => writeFileSync(join(home, LISTENING_FILE), JSON.stringify({ port, pid: process.pid }));
export const forgetListening = (home: string): void => rmSync(join(home, LISTENING_FILE), { force: true });

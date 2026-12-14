import { session } from 'electron';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOCAL_KEY_FILE } from './quitGuard.js';

const LOCAL_COOKIE = 'duckdock_local';

export async function signInWindows(url: string, home: string): Promise<void> {
  const value = readFileSync(join(home, LOCAL_KEY_FILE), 'utf8').trim();
  await session.defaultSession.cookies.set({ url, name: LOCAL_COOKIE, value, httpOnly: true, sameSite: 'strict', path: '/' });
}

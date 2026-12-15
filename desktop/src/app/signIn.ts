import { session } from 'electron';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOCAL_COOKIE, browserCredential } from './credential.js';
import { LOCAL_KEY_FILE } from './quitGuard.js';

export async function signInWindows(url: string, home: string): Promise<void> {
  const value = await browserCredential(url, readFileSync(join(home, LOCAL_KEY_FILE), 'utf8').trim());
  await session.defaultSession.cookies.set({ url, name: LOCAL_COOKIE, value, httpOnly: true, sameSite: 'strict', path: '/' });
}

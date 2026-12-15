import { chmodSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const OWNER_ONLY = 0o600;
export const OWNER_ONLY_FOLDER = 0o700;
export const DEFAULT_HOME = join(homedir(), '.duckdock');
export const DUCKDOCK_HOME = process.env.DUCKDOCK_HOME ?? DEFAULT_HOME;

export function ensureHome(): void {
  mkdirSync(DUCKDOCK_HOME, { recursive: true, mode: OWNER_ONLY_FOLDER });
  chmodSync(DUCKDOCK_HOME, OWNER_ONLY_FOLDER);
  for (const entry of readdirSync(DUCKDOCK_HOME, { withFileTypes: true })) if (entry.isFile()) chmodSync(join(DUCKDOCK_HOME, entry.name), OWNER_ONLY);
}
